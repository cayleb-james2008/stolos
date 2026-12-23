import fs from "node:fs";
import path from "node:path";
import { bareCheck, isMissing, looksLikeCheck, projectChecks, verifyChecks, type CheckRun } from "../checks.ts";
import { isMedia } from "../secret-files.ts";
import { whyFailed } from "../util.ts";
import { answerFor, brokenNow } from "./compare.ts";
import { commandFor, isTestFile, outdated, rewrittenTests, type OldTests } from "./old-tests.ts";
import { folderGone, NO_CODE } from "./reason.ts";
import { agentFact, checkCandidates, checkState, missingLine, missingTool, onlyAdded, runOnCurrent, runOnStart, CHECK_TIMEOUT_MS, SHOWN_NAMES, type CheckFact, type ProofContext } from "./proof.ts";
import { Repeats } from "./repeats.ts";

/** How long the agent waits for a check it asked for: past this a suite is more likely stuck than slow. */
const ASKED_TIMEOUT_MS = 300_000;
/** The agent does not wait longer than this for its old tests; after the work they run anyway. */
const QUICK_S = 20;
const DOCUMENT = /\.(?:md|markdown|rst|adoc)$/i;
const RUNS_TESTS = /(?:^|[^a-z])(?:tests?|verify|pytest|unittest|jest|vitest|mocha|ava|tox|nox|ctest|rspec|phpunit|nextest)(?![a-z])/i;

export type EvidenceHost = ProofContext & {
  /** Checks that ran in this run so far, oldest first. */
  earlierChecks: () => string[];
  /** Commands he said no to in this run, or only in this turn. */
  refused: (thisTurn?: boolean) => string[];
  /** The box's own folder, as the agent sees it. */
  agentTmp: string;
  /** "Ask first": what to tell the agent when he does not want this command; null when it may run. */
  mayRun: (command: string) => Promise<string | null>;
};

/** The checks of one turn: what ran, on exactly which files, and what failed before it already. */
export class Evidence {
  readonly facts: CheckFact[] = [];
  /** Why a check could not run, when one could not. */
  why = "";
  /** The files from before the turn, once they are known. */
  start: string | null = null;
  /** The agent's check commands of this turn, without what hid their result. */
  private commands: string[] = [];
  private notThere = new Set<string>();
  private repeat: Repeats;
  private before = new Map<string, { tree: Promise<string | null>; at: number }>();
  private recording: Promise<void> = Promise.resolve();
  private startRuns = new Map<string, Promise<CheckRun | null>>();
  private asked: Promise<unknown> = Promise.resolve();
  private oldRuns = new Map<string, Promise<OldTests | null>>();
  private told = new Set<string>();
  private seconds = new Map<string, number>();
  private trouble = "";
  private logs = 0;
  private host: EvidenceHost;
  private turnId: string;
  private signal: AbortSignal;

  constructor(host: EvidenceHost, turnId: string, signal: AbortSignal) {
    this.host = host;
    this.turnId = turnId;
    this.signal = signal;
    this.repeat = new Repeats(host.nudge);
  }

  tree(): Promise<string | null> {
    return this.host.snapshots.take(this.host.project).then((s) => s.tree, (err) => ((this.trouble = whyFailed(err)), null));
  }

  /** Why `tree()` found nothing. */
  unread(): string {
    return fs.existsSync(this.host.project) ? "Stolos could not take a copy of the project's files: " + this.trouble + "." : folderGone(this.host.project);
  }

  commandStarted(id: string): void {
    this.before.set(id, { tree: this.tree(), at: Date.now() });
  }

  /** A check-looking command of the agent ended: remember exactly which files it ran on. */
  commandFinished(id: string, typed: string, exit: number, output: string): void {
    const bare = bareCheck(typed, this.host.project);
    if (!bare) return;
    const { command } = bare;
    this.commands.push(command);
    const check = { id: "check_" + id, turnId: this.turnId, command, by: "agent", when: "after" };
    this.repeat.shell(command, exit, output);
    if (bare.direct && isMissing(exit, output)) {
      this.notInstalled(command, missingLine(command, output));
      this.host.emit("check", { ...check, state: "missing", exit, seconds: 0, line: this.why, names: [], tail: output.slice(-8192) });
      return;
    }
    const started = this.before.get(id);
    // A filtered command's exit status is the filter's: Stolos runs the bare one itself.
    if (!started || !bare.direct) return;
    const seconds = (Date.now() - started.at) / 1000;
    const after = this.tree();
    this.recording = this.recording.then(async () => {
      const [from, to] = await Promise.all([started.tree, after]);
      if (!from || !to || !(await onlyAdded(this.host, from, to))) return;
      const fact = agentFact(command, exit, output, from, to, seconds);
      this.add(fact);
      // What counts toward the result must be there for him to read.
      const { line, names, tail } = fact;
      this.host.emit("check", { ...check, state: checkState(fact.exit, false), exit: fact.exit, seconds, line, names: names.slice(0, SHOWN_NAMES), tail, from: fact.before, to: fact.after });
    }).catch(() => {});
  }

  /** Every check seen so far is on record. */
  settled(): Promise<void> {
    return this.recording;
  }

  /** The agent asks for a check. One at a time: two would share the folder they run in. */
  check(typed?: string): Promise<string> {
    const next = this.asked.then(() => this.answer(typed?.trim()));
    this.asked = next.catch(() => {});
    return next;
  }

  private async answer(typed?: string): Promise<string> {
    const bare = typed ? bareCheck(typed, this.host.project) : null;
    const command = bare?.command ?? typed ?? this.candidates()[0];
    if (!command) return "Stolos knows no check for this project. Give the command.";
    const cannot = this.repeat.blocked(command);
    if (cannot) return "Nothing was checked: " + cannot + ". This check cannot run on this computer, so do not ask for it again.";
    const end = this.signal.aborted ? null : await this.tree();
    if (!end) return "It did not run. " + (this.signal.aborted ? "He stopped this." : this.unread());
    const prior = this.repeat.again(command, end);
    if (prior) return prior;
    const no = await this.host.mayRun(command);
    if (no) return no;
    const run = await runOnCurrent(this.host, this.turnId, command, end, this.signal, { by: "agent", timeoutMs: ASKED_TIMEOUT_MS });
    if (!run) return "The sealed box cannot start on this computer, so run it with shell.";
    if (this.signal.aborted) return "Stopped before it finished.";
    if (run.missing) {
      this.notInstalled(command, run.line);
      if (missingTool(run.output)) return "Nothing was checked: " + run.line + ".";
      const other = this.candidates().find((c) => c !== command);
      return "Nothing was checked: " + run.line + ". Call this tool again with a command that runs here" + (other ? ", such as: " + other : "") + ".";
    }
    const log = this.keep(run.output);
    if (run.timedOut) return "Still not finished after 5 minutes, so it was stopped. Run a smaller part of it, or run it with shell if it really takes longer.\nOutput so far: " + log;
    // Anything else it runs this way gets an answer, but only a check counts toward the result.
    if (bare || !typed) {
      this.commands.push(command);
      this.add(run);
    }
    const unchanged = end === this.start;
    const before = run.exit === 0 || unchanged || !this.start ? null : await this.onStart(command, this.start, end);
    const broke = before && run.exit !== 0 ? brokenNow(before, run) : null;
    const answer = answerFor(run, { before, unchanged, log });
    if (run.exit !== 0 && (unchanged || (before !== null && broke === null))) this.repeat.failed(command, end, run.line);
    else if (run.exit === 0 || broke) this.repeat.clear(command);
    if (unchanged || (run.exit !== 0 && (!before || broke))) return answer;
    return [answer, await this.oldTestsNews(end, command, true)].filter(Boolean).join("\n\n");
  }

  /** What old tests, put back as they were, say about these files. Null when none was rewritten or all still pass. */
  async oldTests(end: string, whole: string, quick = false): Promise<OldTests | null> {
    const start = this.start;
    if (!start || start === end) return null;
    const files = rewrittenTests(await this.host.snapshots.changes(this.host.project, start, end));
    if (!files.length) return null;
    const command = commandFor(files, this.commands, whole);
    if (quick && (this.seconds.get(command) ?? 0) > QUICK_S) return null;
    let found = this.oldRuns.get(end);
    if (!found) {
      found = (async () => {
        const run = await runOnStart(this.host, this.turnId, command, start, end, this.signal, { timeoutMs: this.limit(command), only: isTestFile });
        if (!run || run.exit === 0) return null;
        const before = await this.onStart(command, start, end);
        return before && outdated(files, run, before);
      })().catch(() => null);
      this.oldRuns.set(end, found);
    }
    return found;
  }

  /** The same as words for the agent, each failure once. */
  async oldTestsNews(end: string, whole: string, quick = false): Promise<string> {
    const found = await this.oldTests(end, whole, quick);
    const names = found?.names.length ? found.names : (found?.files ?? []);
    if (!found || names.every((n) => this.told.has(n))) return "";
    for (const name of names) this.told.add(name);
    return found.message;
  }

  /** The check for exactly these files: the agent's own last one if it saw them, else one Stolos runs. */
  async proof(end: string, changed: boolean): Promise<CheckFact | null> {
    const last = this.commands.findLast((c) => !this.notThere.has(c));
    let seen: CheckFact | null = (await this.brokenOn(end)) ?? this.facts.findLast((f) => f.after === end && (!changed || f.command === last)) ?? null;
    if (seen && seen.exit === 0 && changed) {
      const verifies = verifyChecks(this.host.project);
      const blocked = verifies.find((c) => this.notThere.has(c));
      if (blocked) {
        this.facts.push(this.repeat.missingFact(blocked, this.repeat.blocked(blocked) ?? this.why, end, this.start));
        return null;
      }
      const unrun = verifies.find((c) => !this.facts.some((f) => f.command === c && f.after === end));
      if (unrun) {
        const run = await runOnCurrent(this.host, this.turnId, unrun, end, this.signal, { timeoutMs: this.limit(unrun) });
        if (!run || this.signal.aborted) return null;
        if (run.missing) {
          this.notInstalled(unrun, run.line);
          this.add(run);
          return null;
        }
        if (run.timedOut) {
          this.host.emit("notice", { text: "The check was still not finished after " + Math.round(this.limit(unrun) / 60_000) + " minutes, so these files are not checked.", tone: "warn" });
          return null;
        }
        this.add(run);
        seen = run.after === end ? run : null;
      }
    }
    if (seen || !changed) return seen ?? null;
    const blockedVerify = verifyChecks(this.host.project).find((c) => this.notThere.has(c));
    if (blockedVerify) {
      this.facts.push(this.repeat.missingFact(blockedVerify, this.repeat.blocked(blockedVerify) ?? this.why, end, this.start));
      return null;
    }
    // Under another name it would still be the check he did not want.
    const no = this.host.refused(true).findLast(looksLikeCheck);
    if (no) {
      this.why = "you said no to `" + no + "`";
      return null;
    }
    // A whole test suite says nothing about a document or a picture. A check the agent chose for it does.
    if (!this.commands.length && this.start) {
      const files = await this.host.snapshots.changes(this.host.project, this.start, end);
      if (files.length && files.every((f) => DOCUMENT.test(f.path) || isMedia(f.path))) {
        this.why = NO_CODE;
        return null;
      }
    }
    for (const command of this.candidates()) {
      const timeoutMs = this.limit(command);
      const run = await runOnCurrent(this.host, this.turnId, command, end, this.signal, { timeoutMs });
      if (!run || this.signal.aborted) return null;
      if (run.missing) {
        this.notInstalled(command, run.line);
        // The project's own check or a missing module stops the search: another check must not cover it.
        if (verifyChecks(this.host.project).includes(command) || missingTool(run.output)) {
          this.add(run);
          return null;
        }
        continue;
      }
      if (run.timedOut) {
        this.host.emit("notice", { text: "The check was still not finished after " + Math.round(timeoutMs / 60_000) + " minutes, so these files are not checked.", tone: "warn" });
        return null;
      }
      this.add(run);
      return run.after === end ? run : null;
    }
    return null;
  }

  /** The failed check that decides, whatever passed on the same files after it: one that shows something newly
   *  broken, else tests that failed before too. The last check on the files counts, so it goes to the end. */
  private async brokenOn(end: string): Promise<CheckFact | null> {
    if (!this.start || end === this.start) return null;
    const here = new Map(this.facts.filter((f) => f.after === end).map((f) => [f.command, f]));
    let decides: CheckFact | null = null;
    for (const fact of here.values()) {
      if (fact.exit === 0) continue;
      const before = await this.onStart(fact.command, this.start, end);
      if (before && brokenNow(before, fact)) {
        decides = fact;
        break;
      }
      // An old lint error says little about the job; the project's check or a test that still fails may be the job.
      if (RUNS_TESTS.test(fact.command) || projectChecks(this.host.project).includes(fact.command)) decides ??= fact;
    }
    if (decides) this.facts.push(...this.facts.splice(this.facts.indexOf(decides), 1));
    return decides;
  }

  /** Another check that passed on these files, when the one that counts did not. */
  alsoPassed(end: string | null): string | undefined {
    return this.facts.findLast((f) => f.after === end && f.exit === 0)?.command;
  }

  /** The same command on the files from before the turn; run once per command. */
  onStart(command: string, start: string, end: string): Promise<CheckRun | null> {
    let run = this.startRuns.get(command);
    if (!run) {
      run = runOnStart(this.host, this.turnId, command, start, end, this.signal, { timeoutMs: this.limit(command) }).catch(() => null);
      this.startRuns.set(command, run);
    }
    return run;
  }

  seen(end: string): boolean {
    return this.facts.some((f) => f.after === end);
  }

  /** The last check that says something about these files. */
  last(end: string | null): CheckFact | undefined {
    return this.facts.findLast((f) => f.after === end) ?? this.facts.at(-1);
  }

  candidates(earlier = this.host.earlierChecks()): string[] {
    const { project } = this.host;
    const no = new Set(this.host.refused().flatMap((c) => [c, bareCheck(c, project)?.command ?? c]));
    return checkCandidates(this.commands, earlier, project, this.notThere).filter((c) => !no.has(c));
  }

  private add(fact: CheckFact): void {
    this.facts.push(fact);
    this.seconds.set(fact.command, fact.seconds);
  }

  private notInstalled(command: string, why: string): void {
    this.notThere.add(command);
    this.repeat.block(command, why);
    this.why = why;
  }

  /** A suite the agent saw take longer gets twice that time. */
  private limit(command: string): number {
    const usual = this.host.timeoutMs ?? CHECK_TIMEOUT_MS;
    return Math.min(Math.max(usual, (this.seconds.get(command) ?? 0) * 2000), Math.max(usual, ASKED_TIMEOUT_MS));
  }

  /** The whole output, where the agent can search it. */
  private keep(output: string): string {
    const name = path.join("checks", ++this.logs + ".log");
    const file = path.join(this.host.box.tmp, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, output);
    return path.join(this.host.agentTmp, name);
  }
}
