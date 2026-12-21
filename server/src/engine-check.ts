import path from "node:path";
import {
  checkCommandsForGate,
  NO_CHECK_MESSAGE,
  receiptHead,
  runCheckCommand,
  sessionCheckCommandsFromEvents,
  updatedContract,
  type CheckInfo,
} from "./check-run.ts";
import { isCheckCommand } from "./shell.ts";
import { applyCheckSummary, parseTestFailure } from "./check-summary.ts";
import { collectEvidenceEventIds } from "./evidence.ts";
import { evaluateReceiptAsync, formatReceipt } from "./gate.ts";
import { parseReceipt } from "./gate-receipt.ts";
import type { FleetEvent, GateResult, ReceiptCheck, ToolState } from "./types.ts";
import type { Store } from "./store.ts";
import { appendUndoReceipt } from "./engine-undo.ts";
import { OUTPUT_TAIL_MAX, tailText } from "./autonomy.ts";

export type CheckCtx = {
  store: Store;
  emit: (sessionId: string | undefined, type: string, data: Record<string, unknown>) => FleetEvent;
  tick: () => number;
  eventsFor: (sessionId: string) => FleetEvent[];
  isDisposed: () => boolean;
};

export type CheckRunResult =
  | { ok: true; gate: GateResult; check: ReceiptCheck }
  | { ok: false; available: false; message: string };

type BaseGate = { turnId: string; event: FleetEvent; gate: GateResult };

function latestGate(events: FleetEvent[], turnId?: string): BaseGate | null {
  let found: BaseGate | null = null;
  for (const ev of events) {
    if (ev.type !== "gate") continue;
    const gate = ev.data?.result as GateResult | undefined;
    if (!gate || typeof gate !== "object") continue;
    const eventTurn = typeof ev.data?.turnId === "string" ? ev.data.turnId : "";
    if (turnId && eventTurn !== turnId) continue;
    found = { turnId: eventTurn || "turn", event: ev, gate };
  }
  return found;
}

function projectPathFor(ctx: CheckCtx, sessionId: string): string {
  const session = ctx.store.getSession(sessionId);
  if (!session) throw Object.assign(new Error("Unknown session"), { status: 404 });
  const project = ctx.store.getProject(session.projectId);
  if (!project) throw Object.assign(new Error("Unknown project"), { status: 404 });
  return project.path;
}

export function checkInfo(ctx: CheckCtx, sessionId: string, turnId?: string): CheckInfo {
  if (!ctx.store.getSession(sessionId)) throw Object.assign(new Error("Unknown session"), { status: 404 });
  const projectPath = projectPathFor(ctx, sessionId);
  const events = ctx.eventsFor(sessionId);
  const base = latestGate(events, turnId);
  if (!base) return { available: true, commands: [], sources: [], message: "No proof to check yet." };
  return checkCommandsForGate(base.gate, projectPath, sessionCheckCommandsFromEvents(events, turnId));
}

function evidenceComplete(edits: GateResult["edits"], checks: ReceiptCheck[], contract: GateResult["done_contract"]): boolean {
  for (const edit of edits) if (edit.eventSeq === undefined) return false;
  for (const check of checks) if (check.eventSeq === undefined) return false;
  if (contract) {
    for (const criterion of contract.criteria) {
      if (criterion.baseline && criterion.baseline.at !== null && criterion.baseline.eventSeq === undefined) return false;
      if (criterion.result && criterion.result.at !== null && criterion.result.eventSeq === undefined) return false;
    }
  }
  return true;
}

export async function runCheck(ctx: CheckCtx, sessionId: string, turnId?: string, commandOverride?: string): Promise<CheckRunResult> {
  if (!ctx.store.getSession(sessionId)) throw Object.assign(new Error("Unknown session"), { status: 404 });
  const projectPath = projectPathFor(ctx, sessionId);
  const events = ctx.eventsFor(sessionId);
  const base = latestGate(events, turnId);
  if (!base) throw Object.assign(new Error("No proof to check yet"), { status: 409 });
  const info = checkCommandsForGate(base.gate, projectPath, sessionCheckCommandsFromEvents(events, turnId));
  const custom = typeof commandOverride === "string" ? commandOverride.trim() : "";
  if (commandOverride !== undefined && (!custom || !isCheckCommand(custom))) {
    return { ok: false, available: false, message: "That command is not a check command." };
  }
  const commands = custom ? [custom] : info.commands;
  if (!custom && !info.available) return { ok: false, available: false, message: info.message || NO_CHECK_MESSAGE };

  const newChecks: ReceiptCheck[] = [];
  for (const command of commands) {
    if (ctx.isDisposed()) break;
    const toolCallId = "check_" + ctx.tick();
    const startedAt = ctx.tick();
    const result = await runCheckCommand(projectPath, command);
    const passed = result.timedOut ? false : result.exitCode === 0;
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
    const ev = ctx.emit(sessionId, "tool.update", { tool });
    const failure = passed ? null : parseTestFailure(result.output);
    newChecks.push({
      command,
      exitCode: result.exitCode,
      passed,
      at: ctx.tick() || startedAt,
      toolCallId,
      eventSeq: ev.seq,
      outputTail: tailText(result.output, OUTPUT_TAIL_MAX),
      approval: "user_approval",
      doorClass: "reversible",
      doorReason: "Runs a check command; no external effect.",
      ...(failure?.failedTests.length ? { failedTests: failure.failedTests, passedTests: failure.passedTests } : {}),
    });
  }
  const latestCheck = newChecks[newChecks.length - 1];
  if (!latestCheck) throw Object.assign(new Error("No check ran"), { status: 409 });

  const edits = base.gate.edits;
  const checks = [...base.gate.checks, ...newChecks];
  const contract = updatedContract(base.gate.done_contract, newChecks);
  const head = receiptHead(base.gate.receiptText);
  const baseParsed = parseReceipt(base.gate.receiptText);
  const baseReadOnly = baseParsed.readOnly;
  const receiptTurn = base.turnId !== "turn" ? base.turnId : head.turnId;
  const ids = collectEvidenceEventIds(contract, edits, checks);
  const allEvents = ctx.eventsFor(sessionId);
  const bySeq = new Map(allEvents.map((ev) => [ev.seq, ev]));
  for (const ev of events) bySeq.set(ev.seq, ev);
  const evidence = ids.map((seq) => {
    const ev = bySeq.get(seq);
    return { seq, sessionId, turnId: receiptTurn, type: ev?.type || "event" };
  });
  const includeLedger = evidenceComplete(edits, checks, contract);
  const receipt = formatReceipt(
    receiptTurn,
    Number(head.startedAt) || 0,
    Number(head.endedAt) || 0,
    head.stopReason,
    edits,
    checks,
    contract,
    {
      ...(includeLedger ? { sessionId, evidence } : {}),
      ...(baseReadOnly.length ? { readOnly: baseReadOnly } : {}),
      checkAvailable: baseParsed.checkAvailable || info.available || Boolean(custom),
    },
  );
  const gate = await evaluateReceiptAsync(receipt, { dir: path.join(ctx.store.dir, "gate-tmp") });
  gate.checks = checks;
  gate.edits = edits;
  gate.readOnly = baseReadOnly;
  applyCheckSummary(gate);
  if (contract) gate.done_contract = contract;
  if (includeLedger) gate.evidenceEventIds = ids;
  if (base.gate.undo) gate.undo = base.gate.undo;
  if (gate.undo?.result) gate.receiptText = appendUndoReceipt(gate.receiptText, gate.undo.result);
  if (ctx.isDisposed()) return { ok: false, available: false, message: "Engine is shutting down." };
  ctx.emit(sessionId, "gate", { result: gate, turnId: receiptTurn });
  return { ok: true, gate, check: latestCheck };
}
