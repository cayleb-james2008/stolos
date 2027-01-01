// Why the work of a run has ended and is not done, in the words that chats of OpenCode use too.
import { STANDS } from "../../../opencode/gui/words.ts";
import { checkFailed } from "../../../shared/check-words.ts";
import type { FleetEvent } from "../types.ts";

/** Nothing when it is done, as far as anyone can tell. A check that failed counts until one passes. */
export function leftOf(events: FleetEvent[], stopReason: string | null | undefined): string | undefined {
  if (stopReason === "error" || stopReason === "connection_lost") return STANDS.failed;
  if (stopReason !== "end_turn") return STANDS.stopped;
  // Of each turn the last word counts: a check he asks for later and Undo write it anew.
  const results = new Map(events.flatMap((e) => (e.type === "result" ? [[e.data.turnId, checkFailed(e.data)] as const] : [])));
  return [...results.values()].findLast((failed) => failed !== undefined) ? STANDS.check : undefined;
}
