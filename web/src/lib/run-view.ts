// Questions the components ask of a run. All answers come from recorded events.
import { askedFor, type Asked } from "../../../opencode/gui/asked.ts";
import { stillFailing, type Ran } from "../../../opencode/gui/checks.ts";
import { inWords } from "../../../opencode/gui/commands.ts";
import { spoken } from "../../../opencode/gui/spoken.ts";
import { checkFailed } from "../../../shared/check-words.ts";
import type { AskState, RunState } from "./run-state.ts";
import type { Check, Helper, PlanStep, Result, Rule, Word } from "./types.ts";
import { commandOf, stepKind, stepWords } from "./tool-text.ts";

export const pendingAsks = (s: RunState): AskState[] => Object.values(s.asks).filter((a) => !a.done);
/** Questions that wait and take words of his own, the oldest first. A card that asks for permission takes none. */
export const openQuestions = (s: RunState): AskState[] => pendingAsks(s).filter((a) => a.kind === "question" && a.freeText);
/** What waits for his yes, the oldest first. */
export const approvals = (s: RunState): AskState[] => pendingAsks(s).filter((a) => a.kind !== "question");
/** He was asked for a yes, and it was a no: by the button, or by words that say so. */
export const isNo = ({ kind, done }: AskState): boolean => kind !== "question" && done?.by === "you" && (["no", "reject"].includes(done.choice ?? "") || (done.choice === "reply" && spoken(done.text ?? "").says === "no"));
/** His answer went to the agent in place of the step. */
export const heldBack = (ask: AskState): boolean => isNo(ask) || (ask.kind !== "question" && ask.done?.by === "you" && ask.done.choice === "reply");

/** How much of this time the work stood still because it needed his answer. */
export const waitedIn = (waits: RunState["waits"], from: number, to: number): number =>
  waits.reduce((ms, w) => ms + Math.max(0, Math.min(to, w.to ?? to) - Math.max(from, w.from)), 0);

/** How long the work that runs has taken so far. */
export const workedFor = (s: RunState, now: number): number => now - s.turnStartedAt - waitedIn(s.waits, s.turnStartedAt, now);

/** What he asked for here, newest first, and how each of it stands. The panel in OpenCode says the same. */
export function askedOf(s: RunState): Asked[] {
  const said = s.items.flatMap((i) => (i.kind === "you" && i.text.trim() ? [{ id: i.id, text: i.text, at: i.at ?? 0 }] : [])).reverse();
  const results = Object.values(s.results).flatMap((r): Ran[] => {
    const failed = checkFailed(r);
    return failed === undefined ? [] : [{ at: r.at, command: turnChecks(s, r.turnId).after?.command ?? "", verdict: failed ? "failed" : "passed", detail: "" }];
  });
  return askedFor(said, s.ends, { works: s.running || workingHelpers(s).length > 0, waits: pendingAsks(s).length > 0, checks: [...s.tested, ...results], noes: s.noes });
}

/** Checks that still fail, beside the last one that ran. */
export const failsStill = (s: RunState): Ran[] => stillFailing(s.tested, s.ends, s.lastCheck);

export const helperList = (s: RunState): Helper[] => Object.values(s.helpers);
export const workingHelpers = (s: RunState): Helper[] => helperList(s).filter((h) => h.state === "working");

/** As the Fleet tab lists them: those of this request, in the order they set out. None moves when it finishes. One of an
 *  earlier request shows there only when he opens it from the chat. */
export const crewOrder = (s: RunState, opened: string | null = null): Helper[] =>
  helperList(s).filter((h) => h.state === "working" || h.startedAt >= s.askedAt || (h.endedAt ?? 0) >= s.askedAt || h.id === opened);

/** What a helper is for, in one line: the first sentence of its brief, without a label such as "Slice:". */
export function helperTask(h: Helper): string {
  const brief = h.task.trim().replace(/^[\w ]{2,20}:\s+/, "");
  const end = brief.search(/[.!?]\s|\n/);
  return end > 0 ? brief.slice(0, end) : brief;
}

/** What it does now. The engine often says only how many steps it has taken. */
export const helperNow = (h: Helper): string => h.doing || [helperTask(h), h.steps ? "step " + h.steps : ""].filter(Boolean).join(", ") || "At work";

export type Status = "Working" | "Needs you" | "Done" | "Stopped" | null;

export function statusWord(s: RunState): Status {
  if (pendingAsks(s).length) return "Needs you";
  if (s.running) return "Working";
  if (s.stopped || lastResult(s)?.word === "STOPPED") return "Stopped";
  return s.turns || s.items.length ? "Done" : null;
}

export function lastResult(s: RunState): Result | null {
  return s.results[s.turnId] ?? (s.turnId ? null : Object.values(s.results).at(-1) ?? null);
}

const runningCheck = (s: RunState): Check | null => s.checks.findLast((c) => c.state === "running") ?? null;

/** The main agent has handed the work out and does nothing itself. */
export const WAITING = "Waiting for helpers";

/** What the main agent is doing this moment, in plain words. Null when nothing runs. */
export function liveLine(s: RunState): string | null {
  const check = runningCheck(s);
  const checking = check?.by === "stolos" ? { after: "Checking: ", before: "Trying the same check without the change: ", "old-tests": "Trying the tests as they were before: " }[check.when] + check.command : null;
  // "Check now" runs when the turn is long over.
  if (s.stopping) return "Stopping";
  if (!s.running) return checking;
  if (pendingAsks(s).length) return "Waiting for your answer";
  if (checking) return checking;
  // What he added stands last while it waits; what the agent is doing stands above it.
  const last = s.items.findLast((i) => !(i.kind === "you" && i.steer));
  if (last?.kind === "work") {
    const step = last.steps.findLast((t) => t.status !== "completed" && t.status !== "failed");
    if (step) return stepKind(step) === "command" ? inWords(commandOf(step), true) : stepWords(step, true);
  }
  if (workingHelpers(s).length) return WAITING;
  return s.writing ? "Writing" : "Thinking";
}

export function goal(s: RunState): string {
  const doing = s.plan.find((p) => p.state === "doing");
  if (doing) return doing.text;
  const asked = s.items.findLast((i) => i.kind === "you" && !i.steer);
  return asked?.kind === "you" ? asked.text.trim().split("\n")[0] : "";
}

export const HEADLINES: Record<Word, string> = {
  VERIFIED: "Done and checked",
  FAILED: "Not working yet",
  FAILED_BEFORE: "Your change is in; this check was already failing before it",
  UNCHECKED: "Changed, not checked yet",
  ANSWERED: "",
  CHECKED: "Checks pass",
  CHECK_FAILED: "Checks fail",
  STOPPED: "Stopped",
  BAD_FACTS: "Could not judge this result",
};

export type Tone = "good" | "warn" | "bad" | "quiet";
export const TONES: Record<Word, Tone> = {
  VERIFIED: "good", CHECKED: "good", FAILED_BEFORE: "warn", UNCHECKED: "warn",
  FAILED: "bad", CHECK_FAILED: "bad", STOPPED: "quiet", ANSWERED: "quiet", BAD_FACTS: "warn",
};

/** How a finished run went, so "Done" is never green over a failed check. */
export function doneTone(s: RunState): Tone {
  const word = lastResult(s)?.word;
  // A saved run may hold a word that is no longer used.
  return word ? (TONES[word] ?? "warn") : "good";
}

/** The check the result rests on, and the same check run on the files from before. One that still runs or
 *  could not run is never one of them; the latter comes back as `missing`, to say why nothing was checked. */
export function turnChecks(s: RunState, turnId: string): { after: Check | null; before: Check | null; missing: Check | null } {
  const mine = s.checks.filter((c) => c.turnId === turnId);
  const ran = mine.filter((c) => c.state !== "missing" && c.state !== "running");
  return {
    after: ran.findLast((c) => c.when === "after") ?? null,
    before: ran.findLast((c) => c.when === "before") ?? null,
    missing: mine.findLast((c) => c.state === "missing") ?? null,
  };
}

/** What was measured about a rule, on the model it came from, never more. */
export const rightLine = ({ right, model }: { right: Rule["right"]; model?: string }): string =>
  "Right " + right.with[0] + " of " + right.with[1] + " times with it, " + right.without[0] + " of " + right.without[1] + " without it" + (model ? " on " + model : "") + ".";

export const planDone = (plan: PlanStep[]): number => plan.filter((p) => p.state === "done").length;
