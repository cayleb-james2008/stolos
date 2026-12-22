// Logs written by earlier versions: a gate verdict becomes a plain result line, the rest is ignored.
import type { RunState } from "./run-state.ts";
import type { FleetEvent, PlanStep, Word } from "./types.ts";

const WORDS: Record<string, Word> = {
  VERIFIED: "VERIFIED",
  FAILED: "FAILED",
  UNPROVEN: "UNCHECKED",
  NEEDS_CHECK: "UNCHECKED",
  "NOT VERIFIED": "UNCHECKED",
  INCONCLUSIVE: "UNCHECKED",
  CHECK_PASSED: "CHECKED",
  CHECK_FAILED: "CHECK_FAILED",
};

export function applyOldGate(s: RunState, ev: FleetEvent, d: any): void {
  const g = d.result;
  const word = WORDS[g?.verdict];
  const turnId = String(d.turnId || s.turnId || ev.seq);
  const known = s.results[turnId];
  if (!word) {
    if (known?.old) delete s.results[turnId];
    return;
  }
  const last = Array.isArray(g.checks) ? g.checks[g.checks.length - 1] : null;
  s.results[turnId] = {
    turnId,
    word,
    line: last ? (last.passed ? "The check passed" : "The check failed") : "No check was run",
    source: g.source === "rattle" ? "rattle" : "ts",
    at: known?.at ?? ev.at,
    undo: { ready: false },
    old: true,
    ...(last?.command ? { oldCommand: String(last.command) } : {}),
  };
  if (!s.items.some((i) => i.kind === "result" && i.turnId === turnId)) s.items.push({ kind: "result", id: "r" + turnId, turnId });
}

export function oldPlan(entries: unknown): PlanStep[] {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) => ({
    text: String(e?.content ?? ""),
    state: e?.status === "completed" ? "done" : e?.status === "in_progress" ? "doing" : "todo",
  }));
}
