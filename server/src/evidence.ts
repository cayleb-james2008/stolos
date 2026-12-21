import type { FleetEvent, DoneContract, ReceiptCheck, ReceiptEdit, ReceiptReadOnly, ToolState } from "./types.ts";
import type { EngineEmit, EvidenceEventMeta, Runtime, TurnRuntime } from "./engine-types.ts";

export type EvidenceEventLine = { seq: number; sessionId: string; turnId: string; type: string };
export type EvidenceRef = { role: string; index: number; seq: number };
export type EvidenceParse = {
  active: boolean;
  session: string;
  turn: string;
  events: EvidenceEventLine[];
  refs: EvidenceRef[];
  malformed: string;
};
export type ReceiptEvidenceMeta = EvidenceEventMeta;
export type EvidenceShape = {
  editCount: number;
  checkCount: number;
  criteria: Array<{ baselineAt: number | null; resultAt: number | null }>;
};

export function emptyEvidenceParse(): EvidenceParse {
  return { active: false, session: "", turn: "", events: [], refs: [], malformed: "" };
}

function malformed(out: EvidenceParse, message: string): void {
  if (!out.malformed) out.malformed = message;
}

/** Parse one additive evidence line. Returns true when the line belongs to the evidence ledger. */
export function parseEvidenceLine(parts: string[], out: EvidenceParse): boolean {
  const kind = parts[0];
  if (kind === "evidence_ledger") {
    out.active = true;
    if (parts.length !== 2 || parts[1] !== "v1") malformed(out, "Evidence ledger version is unsupported: expected evidence_ledger v1.");
    return true;
  }
  if (kind === "session") {
    if (parts.length === 2 && parts[1]) out.session = parts[1];
    else malformed(out, "Evidence session line is malformed.");
    return true;
  }
  if (kind === "turn") {
    if (parts.length === 2 && parts[1]) out.turn = parts[1];
    else malformed(out, "Evidence turn line is malformed.");
    return true;
  }
  if (kind === "evidence_event") {
    const idOk = parts.length === 5 && /^[1-9]\d*$/.test(parts[1] || "");
    if (!idOk) {
      const id = /^\d+$/.test(parts[1] || "") ? Number(parts[1]) : null;
      malformed(
        out,
        id !== null
          ? "Evidence event " + id + " is malformed: expected ID, session, turn and type."
          : "Evidence event line is malformed: expected ID, session, turn and type.",
      );
    } else {
      out.events.push({ seq: Number(parts[1]), sessionId: parts[2], turnId: parts[3], type: parts[4] });
    }
    return true;
  }
  if (kind === "evidence_ref") {
    const ok = parts.length === 4 && /^[a-z_]+$/.test(parts[1] || "") && /^\d+$/.test(parts[2] || "") && /^[1-9]\d*$/.test(parts[3] || "");
    const known = parts[1] === "edit" || parts[1] === "check" || parts[1] === "edit_approval" || parts[1] === "check_approval" || parts[1] === "baseline" || parts[1] === "result";
    if (!ok || !known) malformed(out, "Evidence reference is malformed: expected role, index and ID.");
    else out.refs.push({ role: parts[1], index: Number(parts[2]), seq: Number(parts[3]) });
    return true;
  }
  return false;
}

/** Validate the additive evidence ledger. Old receipts without the marker return null. */
export function validateEvidence(ep: EvidenceParse, shape: EvidenceShape): string | null {
  if (!ep.active) return null;
  if (ep.malformed) return ep.malformed;
  if (!ep.session) return "Evidence session is missing: receipt does not name its session.";
  if (!ep.turn) return "Evidence turn is missing: receipt does not name its turn.";
  const seen = new Set<number>();
  for (const ev of ep.events) {
    if (seen.has(ev.seq)) return "Evidence event " + ev.seq + " is duplicated: two replay events claim this ID.";
    seen.add(ev.seq);
    if (ev.sessionId !== ep.session) return "Evidence event " + ev.seq + " is foreign: it is not from this session.";
    if (ev.turnId !== ep.turn) return "Evidence event " + ev.seq + " is foreign: it is not from this turn.";
  }
  const referenced = new Set<number>();
  for (const ref of ep.refs) {
    if (!seen.has(ref.seq)) return "Evidence event " + ref.seq + " is missing: no replay event resolves it.";
    referenced.add(ref.seq);
  }
  for (const ev of ep.events) {
    if (!referenced.has(ev.seq)) return "Evidence event " + ev.seq + " is unreferenced: no receipt item points to it.";
  }
  const keys = new Set<string>();
  for (const ref of ep.refs) {
    const editRole = ref.role === "edit" || ref.role === "edit_approval";
    const checkRole = ref.role === "check" || ref.role === "check_approval";
    const limit = editRole ? shape.editCount : checkRole ? shape.checkCount : shape.criteria.length;
    if (ref.index >= limit) return "Evidence reference " + ref.role + " " + ref.index + " is out of range.";
    const key = ref.role + ":" + ref.index;
    if (keys.has(key)) return "Evidence reference " + ref.role + " " + ref.index + " is duplicated.";
    keys.add(key);
  }
  for (let i = 0; i < shape.editCount; i++) {
    if (!keys.has("edit:" + i)) return "Evidence reference edit " + i + " is missing.";
  }
  for (let i = 0; i < shape.checkCount; i++) {
    if (!keys.has("check:" + i)) return "Evidence reference check " + i + " is missing.";
  }
  for (let i = 0; i < shape.criteria.length; i++) {
    const c = shape.criteria[i];
    if (c.baselineAt !== null && !keys.has("baseline:" + i)) return "Evidence reference baseline " + i + " is missing.";
    if (c.resultAt !== null && !keys.has("result:" + i)) return "Evidence reference result " + i + " is missing.";
  }
  return null;
}

export function noteEvidenceEvent(turn: TurnRuntime | null | undefined, ev: FleetEvent): void {
  if (!turn || !ev.sessionId) return;
  if (!turn.evidenceEvents) turn.evidenceEvents = new Map();
  turn.evidenceEvents.set(ev.seq, { seq: ev.seq, sessionId: ev.sessionId, turnId: turn.id, type: ev.type });
}

export function noteToolEvent(turn: TurnRuntime | null | undefined, ev: FleetEvent, toolCallId: string | undefined): void {
  noteEvidenceEvent(turn, ev);
  if (!turn || !toolCallId) return;
  if (!turn.toolEventSeq) turn.toolEventSeq = new Map();
  turn.toolEventSeq.set(toolCallId, ev.seq);
}

export function noteFsWriteEvent(
  emit: EngineEmit | undefined,
  rt: Runtime,
  rel: string,
  content: string,
  snapshotKey?: string | null,
): { id: string; seq: number } | null {
  if (!emit || !rt.turn) return null;
  const id = snapshotKey || "fs_write";
  const existing = rt.tools.get(id);
  const tool: ToolState = existing
    ? { ...existing, status: "completed" }
    : {
        toolCallId: id,
        name: "write_file",
        title: "Write file",
        kind: "edit",
        status: "completed",
        rawInput: { path: rel, content },
        content: [{ type: "content", content: { type: "text", text: "Wrote " + rel } }],
      };
  rt.tools.set(id, tool);
  const ev = emit(rt.sessionId, "tool.update", { tool });
  noteToolEvent(rt.turn, ev, id);
  return { id, seq: ev.seq };
}

export function noteApprovalEvent(turn: TurnRuntime | null | undefined, ev: FleetEvent, toolCallId: string | null | undefined): void {
  noteEvidenceEvent(turn, ev);
  if (!turn || !toolCallId) return;
  if (!turn.approvalEventSeq) turn.approvalEventSeq = new Map();
  turn.approvalEventSeq.set(toolCallId, ev.seq);
  if (!turn.approvalInfo) turn.approvalInfo = new Map();
  const data = ev.data || {};
  turn.approvalInfo.set(toolCallId, {
    seq: ev.seq,
    approval: typeof data.approval === "string" ? data.approval : "",
    doorClass: typeof data.doorClass === "string" ? data.doorClass : "",
    doorReason: typeof data.doorReason === "string" ? data.doorReason : "",
  });
}

function applyApprovalInfo(turn: TurnRuntime, item: ReceiptEdit | ReceiptCheck | ReceiptReadOnly): void {
  if (!item.toolCallId) return;
  const info = turn.approvalInfo?.get(item.toolCallId);
  if (!info) return;
  if (!item.approval) item.approval = info.approval;
  if (!item.doorClass) item.doorClass = info.doorClass;
  if (!item.doorReason) item.doorReason = info.doorReason;
}

export function attachContractBaselineSeq(contract: DoneContract | undefined, seq: number): void {
  if (!contract) return;
  for (const c of contract.criteria) {
    if (c.baseline && c.baseline.eventSeq === undefined) c.baseline.eventSeq = seq;
  }
}

export function attachContractResultSeq(contract: DoneContract | undefined, seq: number): void {
  if (!contract) return;
  for (const c of contract.criteria) {
    if (c.result && c.result.eventSeq === undefined) c.result.eventSeq = seq;
  }
}

/** Fill per-item seqs from the turn's emitted event maps before the receipt is written. */
export function attachTurnEvidence(turn: TurnRuntime): void {
  for (const e of turn.edits) {
    if (!e.toolCallId) continue;
    if (e.eventSeq === undefined) e.eventSeq = turn.toolEventSeq?.get(e.toolCallId);
    if (e.approvalEventSeq === undefined) e.approvalEventSeq = turn.approvalEventSeq?.get(e.toolCallId);
    applyApprovalInfo(turn, e);
  }
  for (const c of turn.checks) {
    if (!c.toolCallId) continue;
    if (c.eventSeq === undefined) c.eventSeq = turn.toolEventSeq?.get(c.toolCallId);
    if (c.approvalEventSeq === undefined) c.approvalEventSeq = turn.approvalEventSeq?.get(c.toolCallId);
    applyApprovalInfo(turn, c);
  }
  for (const r of turn.readOnly) {
    if (!r.toolCallId) continue;
    if (r.eventSeq === undefined) r.eventSeq = turn.toolEventSeq?.get(r.toolCallId);
    if (r.approvalEventSeq === undefined) r.approvalEventSeq = turn.approvalEventSeq?.get(r.toolCallId);
    applyApprovalInfo(turn, r);
  }
  const contract = turn.done_contract;
  if (!contract) return;
  for (const crit of contract.criteria) {
    if (crit.evidence.kind !== "check") continue;
    const command = crit.evidence.command.trim();
    for (const field of ["baseline", "result"] as const) {
      const rec = crit[field];
      if (!rec || rec.eventSeq !== undefined || rec.at === null) continue;
      const match = turn.checks.find((c) => c.command.trim() === command && c.at === rec.at && c.eventSeq !== undefined);
      if (match?.eventSeq !== undefined) rec.eventSeq = match.eventSeq;
    }
  }
}

export function collectEvidenceEventIds(contract: DoneContract | undefined, edits: ReceiptEdit[], checks: ReceiptCheck[]): number[] {
  const ids = new Set<number>();
  for (const e of edits) {
    if (e.eventSeq) ids.add(e.eventSeq);
    if (e.approvalEventSeq) ids.add(e.approvalEventSeq);
  }
  for (const c of checks) {
    if (c.eventSeq) ids.add(c.eventSeq);
    if (c.approvalEventSeq) ids.add(c.approvalEventSeq);
  }
  if (contract) {
    for (const c of contract.criteria) {
      if (c.baseline?.eventSeq) ids.add(c.baseline.eventSeq);
      if (c.result?.eventSeq) ids.add(c.result.eventSeq);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

export function evidenceMetaFor(turn: TurnRuntime, ids: number[]): ReceiptEvidenceMeta[] {
  return ids.map((seq) => turn.evidenceEvents?.get(seq) || { seq, sessionId: turn.sessionId, turnId: turn.id, type: "event" });
}
