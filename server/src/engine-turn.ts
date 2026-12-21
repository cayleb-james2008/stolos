import path from "node:path";
import { finalizeContract } from "./done-contract.ts";
import { attachContractResultSeq, attachTurnEvidence, collectEvidenceEventIds, evidenceMetaFor, noteEvidenceEvent } from "./evidence.ts";
import { evaluateReceiptAsync, formatReceipt } from "./gate.ts";
import { detectDefaultCheck, runCheckCommand, sessionCheckCommandsFromEvents } from "./check-run.ts";
import { applyCheckSummary, parseTestFailure } from "./check-summary.ts";
import type { GateResult, SessionRec, ToolState } from "./types.ts";
import type { Runtime, TurnCtx, TurnRuntime } from "./engine-types.ts";
import { cancelPendingSteers } from "./engine-runtime.ts";
import { finalizeTurnUndo } from "./engine-undo.ts";
import { decideAutonomy, isProductEdit, MAX_CONTINUATIONS, MAX_REPAIRS, repairViolation, stepForTurn, type AutonomyState } from "./autonomy.ts";
import { modeRunsReversible, normalizePermissionMode } from "./permission-mode.ts";
import { tailText, OUTPUT_TAIL_MAX } from "./autonomy.ts";
import { isCheckCommand, isMutatingCommand } from "./shell.ts";
import { shortCheckCommand } from "./check-summary.ts";

function autoCheckLine(command: string): string {
  const short = shortCheckCommand(command) || command;
  const lower = short.toLowerCase();
  if (/\b(test|tests|pytest|jest|vitest|mocha)\b/.test(lower)) return "Running tests to check the edit";
  if (/\blint\b/.test(lower)) return "Running lint to check the edit";
  if (/\btypecheck\b/.test(lower)) return "Running typecheck to check the edit";
  if (/\bbuild\b/.test(lower)) return "Running build to check the edit";
  return "Running " + short + " to check the edit";
}

function plainCheckCommand(command: string): boolean {
  const c = String(command || "").trim();
  if (!c || !isCheckCommand(c)) return false;
  if (/[\n\r]/.test(c) || c.includes("<<") || c.includes("`") || c.includes("$(")) return false;
  if (isMutatingCommand(c)) return false;
  return true;
}

function knownAutoCheckCommand(ctx: TurnCtx, rt: Runtime, turn: TurnRuntime, projectPath: string): string | null {
  for (let i = turn.checks.length - 1; i >= 0; i--) {
    const command = String(turn.checks[i].command || "").trim();
    if (command && plainCheckCommand(command)) return command;
  }
  const contract = turn.done_contract;
  if (contract && !contract.invalid) {
    for (const criterion of contract.criteria) {
      if (criterion.evidence.kind !== "check") continue;
      const command = criterion.evidence.command.trim();
      if (command && plainCheckCommand(command)) return command;
    }
  }
  const detected = projectPath ? detectDefaultCheck(projectPath) : null;
  if (detected) return detected;
  const known = sessionCheckCommandsFromEvents(ctx.eventsFor(rt.sessionId), turn.id);
  if (known.length) return known[0];
  return null;
}

/** In Auto and Full access, run one known check for a product edit when no check ran after it. */
async function runAutoCheck(ctx: TurnCtx, rt: Runtime, turn: TurnRuntime, projectPath: string): Promise<void> {
  if (ctx.isDisposed() || !projectPath) return;
  const mode = normalizePermissionMode(ctx.store.getSession(rt.sessionId)?.mode);
  if (!modeRunsReversible(mode)) return;
  if (turn.done_contract?.invalid) return;
  const productEdits = turn.edits.filter((e) => {
    if (!isProductEdit(e)) return false;
    if (e.kind === "shell") {
      const command = String(e.command || "").trim();
      if (/(^|(?:&&|\|\||;|\|)\s*)(?:rm|rmdir|unlink|shred)\b/.test(command) || /\bfind\b.*\s-delete\b/.test(command)) return false;
    }
    return true;
  });
  if (!productEdits.length) return;
  const lastEditAt = Math.max(...productEdits.map((e) => e.at));
  if (turn.checks.some((c) => c.at > lastEditAt)) return;
  const command = knownAutoCheckCommand(ctx, rt, turn, projectPath);
  if (!command) return;
  ctx.emit(rt.sessionId, "notice", { text: autoCheckLine(command), tone: "info" });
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
    outputTail: tailText(result.output, OUTPUT_TAIL_MAX),
    approval: "auto_approval",
    doorClass: "reversible",
    doorReason: "Runs a check command; no external effect.",
    ...(failure?.failedTests.length ? { failedTests: failure.failedTests, passedTests: failure.passedTests } : {}),
  });
}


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
      outputTail: tailText(result.output, OUTPUT_TAIL_MAX),
      ...(failure?.failedTests.length ? { failedTests: failure.failedTests, passedTests: failure.passedTests } : {}),
    });
  }
}

function checkAvailableFor(projectPath: string, contract: TurnRuntime["done_contract"], sessionCommands: string[] = []): boolean {
  if (contract?.criteria.some((c) => c.evidence.kind === "check" && c.evidence.command.trim())) return true;
  if (sessionCommands.some((command) => isCheckCommand(command))) return true;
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
  rt.autonomy = null;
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
  const step = stepForTurn(turn);
  const receipt = formatReceipt(turn.id, turn.startedAt, endedAt, stopReason, turn.edits, turn.checks, contract, {
    sessionId: rt.sessionId,
    evidence: evidenceMetaFor(turn, evidenceIds),
    readOnly: turn.readOnly,
    checkAvailable: checkAvailableFor(
      project?.path || "",
      contract,
      sessionCheckCommandsFromEvents(ctx.eventsFor(rt.sessionId), turn.id),
    ),
    ...(step ? { step } : {}),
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
  const autonomyChain = rt.autonomy;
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
  const project = ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "");
  if (!err && stopReason === "end_turn") await runAutoCheck(ctx, rt, turn, project?.path || "");
  ctx.emit(rt.sessionId, "turn.ended", {
    turnId: turn.id,
    stopReason,
    usage,
    error: err ? String(err.message || err) : undefined,
  });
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
  const step = stepForTurn(turn);
  const violation = repairViolation(turn);
  const guard = violation || (turn.repairUnchangedRerun ? { reason: "unchanged_rerun", paths: [] as string[] } : null);
  const receipt = formatReceipt(turn.id, turn.startedAt, endedAt, stopReason, turn.edits, turn.checks, contract, {
    sessionId: rt.sessionId,
    evidence: evidenceMetaFor(turn, evidenceIds),
    readOnly: turn.readOnly,
    checkAvailable: checkAvailableFor(
      project?.path || "",
      contract,
      sessionCheckCommandsFromEvents(ctx.eventsFor(rt.sessionId), turn.id),
    ),
    ...(step ? { step } : {}),
    ...(guard ? { repairGuard: guard.reason + (guard.paths.length ? ":" + guard.paths.join(",") : "") } : {}),
  });
  let gateResult: GateResult | null = null;
  await queueGate(ctx, rt.sessionId, async () => {
    if (ctx.isDisposed()) return;
    const g: GateResult = await evaluateReceiptAsync(receipt, { dir: path.join(ctx.store.dir, "gate-tmp") });
    if (ctx.isDisposed()) return;
    g.checks = turn.checks;
    g.edits = turn.edits;
    g.readOnly = turn.readOnly;
    applyCheckSummary(g);
    if (violation) {
      g.verdict = "NOT VERIFIED";
      g.summary = "Repair edited test or check configuration (" + violation.paths.join(", ") + "); this check cannot verify the repair.";
    } else if (turn.repairUnchangedRerun) {
      g.verdict = "NOT VERIFIED";
      g.summary = "Repair ran the check again without a change; this check cannot verify the repair.";
    }
    g.evidenceEventIds = evidenceIds;
    if (contract) g.done_contract = contract;
    if (undoInfo) g.undo = undoInfo;
    gateResult = g;
    ctx.emit(rt.sessionId, "gate", { result: g, turnId: turn.id });
    if (rec) ctx.emit(rt.sessionId, "session.updated", { session: rec });
    try {
      ctx.store.compactSessionLog(rt.sessionId);
    } catch {
      // compaction is maintenance; never break a finished turn
    }
  });
  let startedAutonomy = false;
  if (!ctx.isDisposed() && gateResult && !err && stopReason === "end_turn") {
    if (rt.autonomy === autonomyChain && !hasLiveTurn(rt) && !rt.promptInFlight) {
      startedAutonomy = await continueAutonomy(ctx, rt, turn, gateResult, autonomyChain);
    }
  } else if (autonomyChain && rt.autonomy === autonomyChain && (err || stopReason !== "end_turn")) {
    rt.autonomy = null;
  }
  if (autonomyChain && rt.autonomy === autonomyChain && rt.autonomy?.stopped) rt.autonomy = null;
  if (!ctx.isDisposed() && !startedAutonomy) ctx.scheduleIdle(rt);
}

function hasLiveTurn(rt: Runtime): boolean {
  return Boolean(rt.turn && !rt.turn.done);
}

async function continueAutonomy(
  ctx: TurnCtx,
  rt: Runtime,
  turn: TurnRuntime,
  gate: GateResult,
  chain: AutonomyState | null,
): Promise<boolean> {
  if (!chain || rt.autonomy !== chain) return false;
  if (chain.stopped) {
    rt.autonomy = null;
    return false;
  }
  const mode = normalizePermissionMode(ctx.store.getSession(rt.sessionId)?.mode);
  const decision = decideAutonomy(rt, turn, gate, mode);
  if (decision.kind === "stop") {
    ctx.emit(rt.sessionId, "autonomy.stopped", {
      turnId: turn.id,
      reason: decision.reason,
      text: decision.text,
      ...(decision.remaining ? { remaining: decision.remaining } : {}),
      ...(decision.failure ? { failure: decision.failure } : {}),
      ...(decision.tried ? { tried: decision.tried } : {}),
    });
    ctx.emit(rt.sessionId, "notice", {
      text: decision.text,
      tone: /limit|test_or_check|unchanged_rerun|unverified/.test(decision.reason) ? "warn" : "info",
    });
    return false;
  }
  if (decision.kind === "continuation") {
    const meta = {
      kind: "continuation" as const,
      index: decision.index,
      max: MAX_CONTINUATIONS,
      label: decision.label,
      fromTurnId: turn.id,
    };
    const started = await ctx.startAutonomyTurn(rt.sessionId, "Next step: " + decision.label, meta);
    if (!started) {
      if (rt.autonomy === chain && !hasLiveTurn(rt)) {
        rt.autonomy = null;
        ctx.emit(rt.sessionId, "notice", { text: "Could not start the next step; the run stopped.", tone: "warn" });
        return false;
      }
      return true;
    }
    return true;
  }
  if (decision.kind === "repair") {
    const meta = {
      kind: "repair" as const,
      attempt: decision.attempt,
      max: MAX_REPAIRS,
      fromTurnId: turn.id,
      failure: decision.failure,
      previous: decision.previous,
    };
    const started = await ctx.startAutonomyTurn(
      rt.sessionId,
      "Repair attempt " + decision.attempt + ": " + decision.failure.command,
      meta,
    );
    if (!started) {
      if (rt.autonomy === chain && !hasLiveTurn(rt)) {
        rt.autonomy = null;
        ctx.emit(rt.sessionId, "notice", { text: "Could not start a repair attempt; the run stopped.", tone: "warn" });
        return false;
      }
      return true;
    }
    return true;
  }
  return false;
}
