import { uid } from "../util.ts";
import type { PromptImage } from "../types.ts";
import { Additions } from "./added.ts";
import { retold } from "./heard.ts";
import { holdUnstored, reopenHold, withLost, type Hold } from "../attic.ts";
import { verdict, type Facts } from "../verdict.ts";
import type { FileChange } from "../snapshots.ts";
import type { CheckFact } from "./proof.ts";
import { canUndo, keptLater } from "./changes.ts";
import { brokenNow, repairMessage } from "./compare.ts";
import { Evidence, type EvidenceHost } from "./evidence.ts";
import { NO_CODE, reasonFor } from "./reason.ts";
import type { Release } from "./folders.ts";
import { beat } from "./alive.ts";
import { isWrapUpIntent } from "./wrap-up.ts";

export type Block = { type: string; text?: string; data?: string; mimeType?: string };
export type Phase = "working" | "checking" | "closing";

/** What a turn needs from its run. */
export type TurnHost = EvidenceHost & {
  /** Take the project's folder; waits while another run has it. Null when stopped first. */
  folder: (signal: AbortSignal) => Promise<Release | null>;
  phase: (phase: Phase) => void;
  /** `left` is called once the message is with the engine. */
  send: (blocks: Block[], signal: AbortSignal, left: () => void) => Promise<{ stopReason?: string; usage?: unknown }>;
  /** Whether the engine still has the message it was sent last. */
  had: () => boolean;
  /** Resolves when what he added has reached the engine or is queued. */
  steered: () => Promise<void>;
  /** Ask fx to stop; closes it when it does not answer in time. */
  cancel: () => Promise<void>;
  outsideCount: () => number;
  /** What Stolos tells the agent when a big job is ready for a fresh reviewer; null when none is due. */
  review: (files: FileChange[]) => string | null;
  /** Save the turn's outcome under its job shape, so the next helper decision rests on real numbers. */
  remember: (run: { message: string; files: FileChange[]; helper: boolean; word: string; seconds: number }) => void;
  /** True when user asked to wrap up / finish up — halts repairs and new helpers. */
  wrappedUp?: () => boolean;
  onWrapUp?: (files: FileChange[], checks: CheckFact[]) => void;
};

export type Outcome = { stopReason: string; usage: unknown; error?: string };

const MAX_REPAIRS = 2;

const textBlock = (text: string): Block => ({ type: "text", text });

/** One thing he asked, and everything it causes until the result line. */
export class Turn {
  readonly id: string = uid("turn");
  readonly startedAt: number = Date.now();
  /** Everything he said during this turn, exactly. */
  readonly words: string[];
  /** What was checked, and on which files. */
  readonly evidence: Evidence;
  /** What he added while it worked. */
  readonly added: Additions;
  /** He pressed Stop, as against a run that is closed or lost its engine. */
  his = false;
  /** His words in the message that goes out next or is with the engine, until it is known to have them. */
  private going: string[];
  /** The engine has a message in hand. */
  private out = false;
  /** True once the first message has left, so fx has something to steer. */
  begun = false;
  /** Lines the agent has added to his note. */
  notes = 0;
  private abort = new AbortController();
  private stopped: string | null = null;
  private host: TurnHost;
  private release: Release | null = null;
  private usedHelper = false;

  private resume: { start: string; later: string[] } | null;

  /** `going`: all of his that the first message carries. `resume`: a killed turn that goes on in the same turn. */
  constructor(host: TurnHost, words: string, going = [words], resume?: { id: string; startedAt: number; start: string; later: string[] }) {
    if (resume) {
      this.id = resume.id;
      this.startedAt = resume.startedAt;
      this.resume = { start: resume.start, later: resume.later };
    } else this.resume = null;
    this.host = host;
    this.words = [words];
    this.going = going;
    this.evidence = new Evidence(host, this.id, this.signal);
    this.added = new Additions(this.id, (type, data) => host.emit(type, data));
  }

  get signal(): AbortSignal {
    return this.abort.signal;
  }

  /** A helper joined this turn (started by the agent or asked for by the app). */
  markHelper(): void {
    this.usedHelper = true;
  }

  stop(why = "cancelled"): void {
    if (this.stopped) return;
    this.stopped = why;
    this.abort.abort();
  }

  /** His steering that fx did not take; it goes out as the next prompt of this turn. */
  queue(text: string, id?: string, images: PromptImage[] = []): void {
    this.added.queue(text, id, images);
  }

  /** What he added and the engine took into its work. */
  taken(text: string, id: string, images: PromptImage[] = []): void {
    if (this.out) this.going.push(retold(text, images));
    this.added.took(id);
  }

  /** What he said and no engine is known to have. */
  get unheard(): string[] {
    return [...this.going, ...this.added.queuedTexts].filter(Boolean);
  }

  /** `first` is asked once the folder is ours: another run may have changed files or the mode. */
  async run(first: () => Promise<Block[]>): Promise<Outcome> {
    const host = this.host;
    const stopBeat = beat(host.snapshots.dataDir);
    let usage: unknown = null;
    let error: string | undefined;
    let beforeExit: number | null = null;
    let start: string | null = null;
    let hold: Hold | null = null;
    const outsideBefore = host.outsideCount();
    // What fails now may be half-done work of a run beside it, which is not this one's to repair.
    const wrapping = () => this.words.some(isWrapUpIntent) || Boolean(host.wrappedUp?.());
    const mayRepair = () => !wrapping() && repairs < MAX_REPAIRS && !this.others.length;
    let repairs = 0;
    let reviewed = false;
    try {
      host.phase("working");
      this.release = await host.folder(this.signal);
      // Stopped while it waited: nothing is looked at or touched.
      let next: Block[] | null = null;
      if (this.release) {
        // Taken before the prompt leaves, so no tool can run ahead of it.
        if (this.resume) {
          start = this.evidence.start = this.resume.start;
        } else {
          start = this.evidence.start = await this.evidence.tree();
          if (!start) throw new Error(this.evidence.unread());
          // Written down now, so a killed app can still find what changed since here.
          host.emit("turn.snapshot", { turnId: this.id, start });
        }
        hold = this.resume ? reopenHold(host.snapshots.dataDir, host.project, this.id) : await holdUnstored(host.snapshots.dataDir, host.project, start, this.id);
        // Stopped meanwhile: nothing may start an engine for it again.
        if (!this.stopped) {
          next = [...(await first()), ...(this.waiting() ?? [])];
          this.begun = true;
        }
      }
      while (next && start && !this.stopped) {
        host.phase("working");
        const res = await this.send(next);
        next = null;
        usage = res?.usage ?? usage;
        if (res && res.stopReason !== "end_turn") this.stop(String(res.stopReason || "unknown"));
        if (this.stopped) break;
        await this.evidence.settled();
        const end = await this.evidence.tree();
        if (!end) throw new Error(this.evidence.unread());
        if ((next = this.waiting())) continue;
        const changed = end !== start;
        if (!changed && !this.evidence.seen(end)) break;
        if (wrapping()) break;
        host.phase("checking");
        const check = await this.evidence.proof(end, changed);
        await host.steered();
        beforeExit = null;
        if (this.stopped || wrapping()) break;
        if ((next = this.waiting())) continue;
        if (check && check.exit !== 0 && changed) {
          const before = await this.evidence.onStart(check.command, start, end);
          if (this.stopped) break;
          if (before) {
            const broke = brokenNow(before, check);
            if (before.exit === 0 || !broke) beforeExit = before.exit;
            if (broke && mayRepair()) {
              repairs++;
              next = [textBlock(repairMessage(check, before, broke))];
              continue;
            }
          }
        }
        // Tests that were rewritten say nothing about what they used to demand.
        const fine = check && (check.exit === 0 || (beforeExit ?? 0) !== 0);
        const old = changed && fine && mayRepair() ? await this.evidence.oldTestsNews(end, check.command) : "";
        if (this.stopped) break;
        if (old) {
          repairs++;
          next = [textBlock(old)];
          continue;
        }
        // He steered while something else ran: it must not be dropped.
        next = this.waiting();
        // A big job that came out clean gets one fresh reviewer, decided here and not by the model.
        if (!wrapping() && !next && !reviewed && changed && (!check || check.exit === 0)) {
          const files = await this.host.snapshots.changes(this.host.project, start, end).catch(() => []);
          const review = this.host.review(files);
          if (review) {
            reviewed = true;
            next = [textBlock(review)];
          }
        }
      }
    } catch (err) {
      if (!this.stopped) {
        error = String((err as Error).message || err);
        this.stop("error");
      }
    }
    host.phase("closing");
    try {
      await this.report(start, hold, beforeExit, host.outsideCount() - outsideBefore, error);
    } finally {
      this.release?.();
      stopBeat();
    }
    return { stopReason: this.stopped ?? "end_turn", usage, ...(error ? { error } : {}) };
  }

  /** Runs he let work in the folder at the same time, by title. */
  private get others(): string[] {
    return [...(this.release?.others ?? [])];
  }

  private waiting(): Block[] | null {
    const words = this.added.drain();
    this.going.push(...words.map((word) => retold(word.text, word.images)));
    const blocks = words.flatMap((word) => [...(word.text ? [textBlock(word.text)] : []), ...word.images.map((image) => ({ type: "image", data: image.data, mimeType: image.mimeType }))]);
    return words.length ? blocks : null;
  }

  /** The prompt, but a stop must end the wait even when fx does not answer. */
  private async send(blocks: Block[]) {
    const sent = this.host.send(blocks, this.signal, () => ((this.out = true), this.added.left()));
    sent.catch(() => {});
    let onAbort = () => {};
    const stopped = new Promise<null>((resolve) => {
      onAbort = () => void this.host.cancel().then(() => resolve(null), () => resolve(null));
      this.signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([sent, stopped]);
    } finally {
      this.signal.removeEventListener("abort", onAbort);
      if (this.out && this.host.had()) this.going = [];
      this.out = false;
    }
  }

  private async report(start: string | null, hold: Hold | null, beforeExit: number | null, outside: number, error?: string): Promise<void> {
    await this.evidence.settled();
    const end = start ? await this.evidence.tree() : null;
    let files: FileChange[] = [];
    if (start && end && start !== end) files = await this.host.snapshots.changes(this.host.project, start, end).catch(() => []);
    if (start && end && hold) files = await hold.settle(files, start);
    else hold?.drop();
    if (this.resume?.later.length && files.length) files = keptLater(files, this.resume.later);
    this.release?.seal();
    const others = this.others;
    const shared = others.length ? { shared: others } : {};
    // A deleted file can come back beside the other run's work; a changed one may be that work.
    if (others.length) files = files.map((f) => (f.kept && f.status === "changed" ? { ...f, kept: false, note: "Changed. Too big to show, and another run may have changed it." } : f));
    if (start && end && (start !== end || files.length)) this.host.emit("changes", { turnId: this.id, from: start, to: end, files, ...shared });
    const facts: Facts = {
      // No files were looked at when it never got as far as the first snapshot.
      start: start ?? "none",
      end: end ?? "none",
      files: files.length,
      stopped: this.stopped,
      checks: this.evidence.facts,
      before: beforeExit === null ? null : { exit: beforeExit },
      outside,
    };
    const result = await verdict(withLost(facts, files));
    try {
      this.host.remember({ message: this.words[0] ?? "", files, helper: this.usedHelper, word: result.word, seconds: (Date.now() - this.startedAt) / 1000 });
    } catch {
      // the measured record must never break a run
    }
    const seen = this.evidence.last(end);
    const outdated = result.word === "VERIFIED" && end && seen ? await this.evidence.oldTests(end, seen.command) : null;
    const reason = reasonFor(result.word, result.line, {
      stopped: this.stopped,
      error,
      missing: this.evidence.why,
      checkable: this.evidence.candidates([]).length > 0,
      check: seen,
      outdated: outdated?.names,
      passed: this.evidence.alsoPassed(end),
    });
    this.host.emit("result", { turnId: this.id, ...result, seconds: (Date.now() - this.startedAt) / 1000, undo: { ready: canUndo(files, others.length > 0) }, ...shared, ...(result.word === "UNCHECKED" && this.evidence.why === NO_CODE ? { noCode: true } : {}), ...(outside ? { outside } : {}), ...(reason ? { reason } : {}) });
    if (this.words.some(isWrapUpIntent) || this.host.wrappedUp?.()) {
      const finalChecks = !this.stopped && end ? this.evidence.facts.filter((c) => c.after === end) : [];
      this.host.onWrapUp?.(files, finalChecks);
    }
  }
}
