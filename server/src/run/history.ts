import type { FleetEvent } from "../types.ts";
import type { FileChange } from "../snapshots.ts";

export type TurnTrees = { turnId: string; from: string; to: string; files: FileChange[] };

/** Every turn that changed files, oldest first, as recorded in the log. */
export function changedTurns(events: FleetEvent[]): TurnTrees[] {
  return events.filter((e) => e.type === "changes").map((e) => e.data as unknown as TurnTrees);
}

/** The turn the log leaves open: it began, and no end of it was recorded. */
export function openTurn(events: FleetEvent[]): string | null {
  const last = events.findLast((e) => e.type === "turn.started" || e.type === "turn.ended");
  return last?.type === "turn.started" ? String(last.data.turnId || "turn") : null;
}

/** The tree taken just before a turn's prompt left, written when it was taken. */
export function turnStart(events: FleetEvent[], turnId: string): string | null {
  const found = events.findLast((e) => e.type === "turn.snapshot" && e.data.turnId === turnId);
  return typeof found?.data.start === "string" ? found.data.start : null;
}

export function lastResult(events: FleetEvent[], turnId?: string): Record<string, unknown> | null {
  const found = events.findLast((e) => e.type === "result" && (!turnId || e.data.turnId === turnId));
  return found ? found.data : null;
}

/** Checks that ran in this run, oldest first. Never a plain shell command: he may have refused it. */
export const pastChecks = (events: FleetEvent[]): string[] =>
  events.filter((e) => e.type === "check" && e.data.when !== "old-tests" && typeof e.data.command === "string").map((e) => String(e.data.command));

/** Commands he said no to, and not yes later. Stolos does not run them by itself either. */
export function refusedCommands(events: FleetEvent[]): string[] {
  const asked = new Map<string, string>();
  const no = new Set<string>();
  for (const { type, data } of events) {
    if (type === "ask" && typeof data.command === "string") asked.set(String(data.id), data.command);
    const command = type === "ask.done" ? asked.get(String(data.id)) : undefined;
    if (!command) continue;
    if (data.choice === "no" || data.choice === "reply") no.add(command);
    else if (data.choice) no.delete(command);
  }
  return [...no];
}
