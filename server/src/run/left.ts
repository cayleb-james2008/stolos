// Why the work of a run has ended and is not done, in the words that chats of OpenCode use too.
import { failing, type Ran } from "../../../opencode/gui/checks.ts";
import { STANDS } from "../../../opencode/gui/words.ts";
import { checkFailed } from "../../../shared/check-words.ts";
import type { FleetEvent } from "../types.ts";

/** Nothing when it is done, as far as anyone can tell. A check that failed counts until it passes. */
export function leftOf(events: FleetEvent[], stopReason: string | null | undefined): string | undefined {
  if (stopReason === "error" || stopReason === "connection_lost") return STANDS.failed;
  if (stopReason !== "end_turn") return STANDS.stopped;
  const commands = new Map<unknown, string>(), results = new Map<unknown, Ran>();
  for (const { type, at, data } of events) {
    if (type === "check" && data.when === "after" && data.state !== "missing") commands.set(data.turnId, String(data.command ?? ""));
    if (type !== "result") continue;
    // Of each turn the last word counts: a check he asks for later and Undo write it anew.
    const failed = checkFailed(data), first = results.get(data.turnId)?.at ?? at;
    results.delete(data.turnId);
    if (failed !== undefined) results.set(data.turnId, { at: first, command: commands.get(data.turnId) ?? "", verdict: failed ? "failed" : "passed", detail: "" });
  }
  const all = [...results.values()];
  return failing(all, all).length ? STANDS.check : undefined;
}
