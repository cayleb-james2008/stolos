// "Wrap up" / "finish up" stop-expanding protocol (owner rule 2026-12-24):
// merge or save what is proven, report what is not, stop spawning new helpers or checks, and pin across compactions.
import type { FleetEvent, WorktreeRec } from "../types.ts";
import type { FileChange } from "../snapshots.ts";
import type { CheckFact } from "./proof.ts";
import { mergeWorktree, worktreeStatus, type MergeResult } from "./worktrees.ts";

const WRAP_UP_RE = /\b(?:wrap\s+up|finish\s+up|wrap\s+it\s+up|finish\s+this\s+up|wrap\s+this\s+up)\b/i;

export const WRAP_UP_PIN =
  "WRAP-UP PINNED: User asked to wrap up. Merge or save what is proven, report what is not, and stop — spawn no new helpers, checks, or features.";

/** True when the user's message asks to wrap up / finish up. */
export function isWrapUpIntent(text?: string | null): boolean {
  return Boolean(text && WRAP_UP_RE.test(text));
}

/** True when any message, steer, or wrapup event in the session log pinned wrap-up mode. */
export function hasWrapUpInLog(log: FleetEvent[]): boolean {
  for (const ev of log) {
    if (ev.type === "wrapup.done") return true;
    if ((ev.type === "user.message" || ev.type === "turn.steered") && isWrapUpIntent(String(ev.data?.text ?? ""))) {
      return true;
    }
  }
  return false;
}

export type WrapUpLedger = {
  summary: string;
  proven: string[];
  unproven: string[];
  merged: boolean;
  mergeMessage?: string;
};

export type WrapUpCheck = Pick<CheckFact, "command" | "exit">;

/** Build a concise, evidence-only ledger of what passed vs what did not. */
export function buildWrapUpLedger(input: {
  files: FileChange[];
  checks: WrapUpCheck[];
  worktree?: WorktreeRec | null;
  mergeResult?: MergeResult | null;
}): WrapUpLedger {
  const proven: string[] = [];
  const unproven: string[] = [];

  for (const c of input.checks) {
    if (c.exit === 0) proven.push(`check passed: ${c.command}`);
    else unproven.push(`check failed (exit ${c.exit}): ${c.command}`);
  }
  if (input.files.length && !proven.length) {
    unproven.push(`${input.files.length} changed file(s) without a passing verification check`);
  } else if (input.files.length) {
    proven.push(`${input.files.length} changed file(s) saved`);
  }

  let merged = false;
  let mergeMessage: string | undefined;
  if (input.mergeResult) {
    merged = input.mergeResult.merged;
    mergeMessage = input.mergeResult.message;
    if (input.mergeResult.merged) proven.push(input.mergeResult.message);
    else if (!input.mergeResult.ok) unproven.push(input.mergeResult.message);
  } else if (input.worktree) {
    const st = worktreeStatus(input.worktree);
    if (st.exists && (st.dirty || st.ahead > 0)) {
      unproven.push(`worktree ${input.worktree.branch} preserved unmerged (${st.changedFiles.length} file(s))`);
    }
  }

  const head = proven.length ? `Wrapped up — proven: ${proven.join("; ")}.` : "Wrapped up — nothing verified yet.";
  const tail = unproven.length ? ` Not proven: ${unproven.join("; ")}.` : "";
  return { summary: head + tail, proven, unproven, merged, ...(mergeMessage ? { mergeMessage } : {}) };
}

/** Execute wrap-up: merge proven worktree changes when clean/verified, else preserve worktree and report ledger. */
export function executeWrapUp(input: {
  project: string;
  worktree?: WorktreeRec | null;
  files: FileChange[];
  checks: WrapUpCheck[];
  emit?: (type: string, data: Record<string, unknown>) => void;
}): WrapUpLedger {
  const allChecksPassed = input.checks.length > 0 && input.checks.every((c) => c.exit === 0);
  let mergeResult: MergeResult | null = null;

  if (input.worktree && allChecksPassed) {
    mergeResult = mergeWorktree(input.project, input.worktree, {
      commitMessage: `Wrap up proven work (${input.worktree.branch})`,
      cleanup: true,
    });
  }

  const ledger = buildWrapUpLedger({
    files: input.files,
    checks: input.checks,
    worktree: input.worktree,
    mergeResult,
  });

  input.emit?.("wrapup.done", {
    summary: ledger.summary,
    proven: ledger.proven,
    unproven: ledger.unproven,
    merged: ledger.merged,
    ...(input.worktree ? { branch: input.worktree.branch } : {}),
  });
  return ledger;
}
