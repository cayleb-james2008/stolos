// "Wrap up" / "finish up" stop-expanding protocol (owner rule 2026-12-24):
// save what is proven, report what is not, stop spawning new helpers or checks, and pin across compactions.
import type { FleetEvent } from "../types.ts";
import { once } from "./heard.ts";
import type { FileChange } from "../snapshots.ts";
import type { CheckFact } from "./proof.ts";

const WRAP_UP_RE = /\b(?:wrap\s+up|finish\s+up|wrap\s+it\s+up|finish\s+this\s+up|wrap\s+this\s+up)\b/i;

export const WRAP_UP_PIN =
  "WRAP-UP PINNED: User asked to wrap up. Save what is proven, report what is not, and stop — spawn no new helpers, checks, or features.";

/** True when the user's message asks to wrap up / finish up. */
export function isWrapUpIntent(text?: string | null): boolean {
  return Boolean(text && WRAP_UP_RE.test(text));
}

/** True when any message, steer, or wrapup event in the session log pinned wrap-up mode. */
export function hasWrapUpInLog(log: FleetEvent[]): boolean {
  for (const ev of once(log)) {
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
};

export type WrapUpCheck = Pick<CheckFact, "command" | "exit">;

/** Build a concise, evidence-only ledger of what passed vs what did not. */
export function buildWrapUpLedger(input: { files: FileChange[]; checks: WrapUpCheck[] }): WrapUpLedger {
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

  const head = proven.length ? `Wrapped up — proven: ${proven.join("; ")}.` : "Wrapped up — nothing verified yet.";
  const tail = unproven.length ? ` Not proven: ${unproven.join("; ")}.` : "";
  return { summary: head + tail, proven, unproven };
}

/** Says what is proven and what is not. The work itself already lies in the folder. */
export function executeWrapUp(input: { files: FileChange[]; checks: WrapUpCheck[]; emit?: (type: string, data: Record<string, unknown>) => void }): WrapUpLedger {
  const ledger = buildWrapUpLedger(input);
  input.emit?.("wrapup.done", { summary: ledger.summary, proven: ledger.proven, unproven: ledger.unproven });
  return ledger;
}
