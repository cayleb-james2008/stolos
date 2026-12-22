import { verdict } from "../verdict.ts";
import { withLost } from "../attic.ts";
import { canUndo } from "./changes.ts";
import { reasonFor } from "./reason.ts";
import { checkCandidates, runOnCurrent, type CheckFact, type ProofContext } from "./proof.ts";
import { changedTurns, lastResult } from "./history.ts";
import type { FleetEvent } from "../types.ts";

/** "Check now": the same kind of check as after a turn, on the files as they are. */
export async function checkNow(ctx: ProofContext, events: FleetEvent[], command: string | undefined, signal: AbortSignal): Promise<void> {
  const lastCheck = events.findLast((e) => e.type === "check" && e.data.state !== "missing" && e.data.when !== "old-tests")?.data.command;
  const list = command?.trim() ? [command.trim()] : checkCandidates([], typeof lastCheck === "string" ? [lastCheck] : [], ctx.project);
  if (!list.length) throw Object.assign(new Error("There is no check for this project yet."), { status: 400 });
  const last = lastResult(events);
  const turnId = String(last?.turnId ?? "");
  // A passing check does not finish work that was stopped.
  const unfinished = last?.word === "STOPPED";
  const started = Date.now();
  const end = (await ctx.snapshots.take(ctx.project)).tree;
  let run: CheckFact | null = null;
  for (const next of list) {
    run = await runOnCurrent(ctx, turnId, next, end, signal);
    if (!run?.missing) break;
  }
  if (run?.missing) throw Object.assign(new Error("Nothing was checked: " + run.line + "."), { status: 400 });
  if (!run) throw Object.assign(new Error("Checks need the sealed box, which cannot start on this computer."), { status: 409 });
  const turn = changedTurns(events).find((t) => t.turnId === turnId);
  if (unfinished || !turn || run.timedOut || signal.aborted) return;
  const facts = { start: turn.from, end: run.after, files: turn.files.length, checks: [run], outside: Number(last?.outside ?? 0) };
  const result = await verdict(withLost(facts, turn.files));
  const why = reasonFor(result.word, result.line, { stopped: null, missing: "", checkable: true, check: run });
  // It says something about the files as they are, and he should know that they are not the agent's any more.
  const reason = turn.to === end ? why : (why ?? run.line + ".") + " The files have changed since that answer; this is about how they are now.";
  const shared = last?.shared ? { shared: last.shared } : {};
  ctx.emit("result", { turnId, ...result, ...shared, ...(reason ? { reason } : {}), seconds: (Date.now() - started) / 1000, undo: { ready: canUndo(turn.files, "shared" in shared) } });
}
