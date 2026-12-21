import path from "node:path";
import { finalizeContract } from "./done-contract.ts";
import { attachContractResultSeq, attachTurnEvidence, collectEvidenceEventIds, evidenceMetaFor, noteEvidenceEvent } from "./evidence.ts";
import { evaluateReceiptAsync, formatReceipt } from "./gate.ts";
import { detectDefaultCheck, runCheckCommand } from "./check-run.ts";
import { applyCheckSummary, parseTestFailure } from "./check-summary.ts";
import type { GateResult, SessionRec, ToolState } from "./types.ts";
import type { Runtime, TurnCtx, TurnRuntime } from "./engine-types.ts";
import { cancelPendingSteers } from "./engine-runtime.ts";
import { finalizeTurnUndo } from "./engine-undo.ts";


async function runLateContractChecks(ctx: TurnCtx, rt: Runtime, turn: TurnRuntime, projectPath: string): Promise<void> {
  const contract = turn.done_contract;
  if (!contract || !contract.late || contract.invalid || !projectPath) return;
  const lastEditAt = turn.edits.length ? Math.max(...turn.edits.map((e) => e.at)) : null;
  const ran = new Set<string>();
  for (const criterion of contract.criteria) {
    if (criterion.evidence.kind !== "check") continue;
    const command = criterion.evidence.command.trim();
    if (!command || ran.has(command)) continue;
    if (turn.checks.some((c) => c.command.trim() === command && lastEditAt !== null && c.at > lastEditAt)) continue;
    ran.add(command);
    const startedAt = ctx.tick();
    const result = await runCheckCommand(projectPath, command);
    const passed = !result.timedOut && result.exitCode === 0;
    const toolCallId = "check_" + ctx.tick();
    const tool: ToolState = {
      toolCallId,
      name: "shell",
      title: result.timedOut ? "Check timed out" : "Check",
      kind: "execute",
      status: result.timedOut ? "failed" : "completed",
      rawInput: { command, cwd: projectPath },
      rawOutput: {
        ...(result.exitCode !== null ? { exit_code: result.exitCode } : {}),
        ...(result.timedOut ? { timed_out: true } : {}),
        stdout: result.output,
      },
    };
    const ev = ctx.emit(rt.sessionId, "tool.update", { tool });
    noteEvidenceEvent(turn, ev);
    const failure = passed ? null : parseTestFailure(result.output);
    turn.checks.push({
      command,
      exitCode: result.exitCode,
      passed,
      at: ctx.tick() || startedAt,
      toolCallId,
      eventSeq: ev.seq,
      ...(failure?.failedTests.length ? { failedTests: failure.failedTests, passedTests: failure.passedTests } : {}),
    });
  }
}

function checkAvailableFor(projectPath: string, contract: TurnRuntime["done_contract"]): boolean {
  if (contract?.criteria.some((c) => c.evidence.kind === "check" && c.evidence.command.trim())) return true;
  return Boolean(projectPath && detectDefaultCheck(projectPath));
}

/** Run gate work in finish order per session, even when an earlier kernel evaluation is slow. */
function queueGate(ctx: TurnCtx, sessionId: string, work: () => Promise<void>): Promise<void> {
  const previous = ctx.gateQueues.get(sessionId) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(work);
  const tail = current.catch(() => {});
  ctx.gateQueues.set(sessionId, tail);
  void tail.finally(() => {
    if (ctx.gateQueues.get(sessionId) === tail) ctx.gateQueues.delete(sessionId);
  });
  return current;
}

/** Finish an in-flight turn after the connection is gone, with the receipt seen so far. */
export async function finishBrokenTurn(ctx: TurnCtx, rt: Runtime, stopReason: string, status: SessionRec["status"]): Promise<void> {
  if (ctx.isDisposed() || !rt.turn || rt.turn.done) return;
  ctx.clearCancel(rt);
  cancelPendingSteers(rt);
  if (!ctx.store.getSession(rt.sessionId)) {
    rt.turn.done = true;
    rt.turn = null;
    rt.permissions.clear();
    return;
  }
  const turn = rt.turn;
  turn.done = true;
  rt.turn = null;
  ctx.resolvePendingPermissions(rt);
  ctx.failOpenTools(rt, stopReason === "cancelled" ? "The turn was cancelled before this step finished." : "The engine disconnected before this step finished.");
  const rec = ctx.store.updateSession(rt.sessionId, { status, updatedAt: Date.now(), lastStopReason: stopReason });
  ctx.emit(rt.sessionId, "turn.ended", { turnId: turn.id, stopReason, usage: null });
  const endedAt = ctx.tick();
  const project = ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "");
  const undoInfo = finalizeTurnUndo(ctx.store, turn, project?.path || "");
  await runLateContractChecks(ctx, rt, turn, project?.path || "");
  attachTurnEvidence(turn);
  const contract = finalizeContract(project?.path || "", turn, endedAt);
  if (contract) {
    const ev = ctx.emit(rt.sessionId, "done_contract", { turnId: turn.id, done_contract: contract });
    noteEvidenceEvent(turn, ev);
    attachContractResultSeq(contract, ev.seq);
  }
  const evidenceIds = collectEvidenceEventIds(contract, turn.edits, turn.checks);
  if (contract) contract.evidenceEventIds = evidenceIds;
  const receipt = formatReceipt(turn.id, turn.startedAt, endedAt, stopReason, turn.edits, turn.checks, contract, {
    sessionId: rt.sessionId,
    evidence: evidenceMetaFor(turn, evidenceIds),
    readOnly: turn.readOnly,
    checkAvailable: checkAvailableFor(project?.path || "", contract),
  });
  await queueGate(ctx, rt.sessionId, async () => {
    if (ctx.isDisposed()) return;
    const g = await evaluateReceiptAsync(receipt, { dir: path.join(ctx.store.dir, "gate-tmp") });
    if (ctx.isDisposed()) return;
    g.checks = turn.checks;
    g.edits = turn.edits;
    g.readOnly = turn.readOnly;
    applyCheckSummary(g);
    g.evidenceEventIds = evidenceIds;
    if (contract) g.done_contract = contract;
    if (undoInfo) g.undo = undoInfo;
    ctx.emit(rt.sessionId, "gate", { result: g, turnId: turn.id });
    if (rec) ctx.emit(rt.sessionId, "session.updated", { session: rec });
    try {
      ctx.store.compactSessionLog(rt.sessionId);
    } catch {
      // compaction is maintenance; never break a finished turn
    }
  });
}

export async function finishTurn(ctx: TurnCtx, rt: Runtime, turn: TurnRuntime, result: any, err: Error | null): Promise<void> {
  if (ctx.isDisposed() || turn.done) return;
  ctx.clearCancel(rt);
  cancelPendingSteers(rt);
  turn.done = true;
  const endedAt = ctx.tick();
  const stopReason = String(result?.stopReason || (err ? "error" : "unknown"));
  const usage = result?.usage || null;
  const rec = ctx.store.updateSession(rt.sessionId, {
    status: err ? "error" : "idle",
    updatedAt: Date.now(),
    lastStopReason: stopReason,
  });
  rt.turn = null;
  ctx.resolvePendingPermissions(rt);
  ctx.failOpenTools(rt, stopReason === "cancelled" ? "The turn was cancelled before this step finished." : "The turn ended before this step finished.");
  ctx.emit(rt.sessionId, "turn.ended", {
    turnId: turn.id,
    stopReason,
    usage,
    error: err ? String(err.message || err) : undefined,
  });
  const project = ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "");
  const undoInfo = finalizeTurnUndo(ctx.store, turn, project?.path || "");
  await runLateContractChecks(ctx, rt, turn, project?.path || "");
  attachTurnEvidence(turn);
  const contract = finalizeContract(project?.path || "", turn, endedAt);
  if (contract) {
    const ev = ctx.emit(rt.sessionId, "done_contract", { turnId: turn.id, done_contract: contract });
    noteEvidenceEvent(turn, ev);
    attachContractResultSeq(contract, ev.seq);
  }
  const evidenceIds = collectEvidenceEventIds(contract, turn.edits, turn.checks);
  if (contract) contract.evidenceEventIds = evidenceIds;
  const receipt = formatReceipt(turn.id, turn.startedAt, endedAt, stopReason, turn.edits, turn.checks, contract, {
    sessionId: rt.sessionId,
    evidence: evidenceMetaFor(turn, evidenceIds),
    readOnly: turn.readOnly,
    checkAvailable: checkAvailableFor(project?.path || "", contract),
  });
  await queueGate(ctx, rt.sessionId, async () => {
    if (ctx.isDisposed()) return;
    const g: GateResult = await evaluateReceiptAsync(receipt, { dir: path.join(ctx.store.dir, "gate-tmp") });
    if (ctx.isDisposed()) return;
    g.checks = turn.checks;
    g.edits = turn.edits;
    g.readOnly = turn.readOnly;
    applyCheckSummary(g);
    g.evidenceEventIds = evidenceIds;
    if (contract) g.done_contract = contract;
    if (undoInfo) g.undo = undoInfo;
    ctx.emit(rt.sessionId, "gate", { result: g, turnId: turn.id });
    if (rec) ctx.emit(rt.sessionId, "session.updated", { session: rec });
    try {
      ctx.store.compactSessionLog(rt.sessionId);
    } catch {
      // compaction is maintenance; never break a finished turn
    }
  });
  if (!ctx.isDisposed()) ctx.scheduleIdle(rt);
}
