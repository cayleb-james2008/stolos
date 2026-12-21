import type { DoneContract, DoneContractResult, ReceiptCheck, ReceiptEdit, ReceiptReadOnly, ReceiptStep } from "./types.ts";
import { emptyEvidenceParse, parseEvidenceLine, type EvidenceParse, type ReceiptEvidenceMeta } from "./evidence.ts";

/** Escape one receipt field into a single safe token: no whitespace, controls or line breaks. */
export function receiptToken(value: unknown, max = 512): string {
  const text = String(value ?? "").slice(0, max);
  let out = "";
  for (const ch of text) {
    if (ch === "%") out += "%25";
    else if (/[A-Za-z0-9_.+:=/@-]/.test(ch)) out += ch;
    else {
      for (const byte of Buffer.from(ch, "utf8")) out += "%" + byte.toString(16).toUpperCase().padStart(2, "0");
    }
  }
  return out;
}

/** Escape a check command field while keeping ordinary printable commands readable. */
export function receiptCommand(value: unknown, max = 400): string {
  const text = String(value ?? "").slice(0, max);
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) || 0;
    if (ch === "%") out += "%25";
    else if (ch === "\n" || ch === "\r" || ch === "\t" || code < 0x20 || code === 0x7f) out += "%" + code.toString(16).toUpperCase().padStart(2, "0");
    else out += ch;
  }
  return out.replace(/ +/g, " ").trim();
}

function resultExit(r: DoneContractResult | undefined): string {
  return r && r.exitCode !== null ? String(r.exitCode) : "-";
}

function resultAt(r: DoneContractResult | undefined): string {
  return r && r.at !== null ? String(r.at) : "-";
}

function resultState(r: DoneContractResult | undefined): string {
  return r ? r.state : "missing";
}

function contractLines(done_contract: DoneContract): string[] {
  const lines: string[] = [];
  lines.push("contract_request " + receiptToken(done_contract.request || "-", 2048));
  if (done_contract.late) lines.push("contract_late yes");
  if (done_contract.invalid) lines.push("contract_invalid " + receiptToken(done_contract.invalid, 400));
  done_contract.criteria.forEach((c, index) => {
    const kind = c.evidence.kind === "artifact" ? "artifact" : "check";
    const target = c.evidence.kind === "artifact" ? c.evidence.path : c.evidence.command;
    lines.push(
      "criterion " +
        index +
        " " +
        kind +
        " " +
        receiptToken(target, 400) +
        " " +
        receiptToken(c.criterion, 400) +
        " " +
        resultState(c.baseline) +
        " " +
        resultExit(c.baseline) +
        " " +
        resultAt(c.baseline) +
        " " +
        resultState(c.result) +
        " " +
        resultExit(c.result) +
        " " +
        resultAt(c.result),
    );
  });
  return lines;
}

export type ReceiptFormatOptions = {
  sessionId?: string;
  turnId?: string;
  evidence?: ReceiptEvidenceMeta[];
  readOnly?: ReceiptReadOnly[];
  checkAvailable?: boolean;
  step?: ReceiptStep;
  repairGuard?: string;
};

function evidenceLines(
  turnId: string,
  edits: ReceiptEdit[],
  checks: ReceiptCheck[],
  done_contract: DoneContract | undefined,
  opts: ReceiptFormatOptions,
): string[] {
  const refs: Array<{ role: string; index: number; seq: number }> = [];
  const add = (role: string, index: number, seq: number | undefined) => {
    if (seq !== undefined) refs.push({ role, index, seq });
  };
  const lines = ["evidence_ledger v1", "session " + receiptToken(opts.sessionId)];
  edits.forEach((e, i) => {
    add("edit", i, e.eventSeq);
    add("edit_approval", i, e.approvalEventSeq);
  });
  checks.forEach((c, i) => {
    add("check", i, c.eventSeq);
    add("check_approval", i, c.approvalEventSeq);
  });
  done_contract?.criteria.forEach((c, i) => {
    add("baseline", i, c.baseline?.eventSeq);
    add("result", i, c.result?.eventSeq);
  });
  const meta = new Map((opts.evidence || []).map((e) => [e.seq, e]));
  const ids = [...new Set(refs.map((r) => r.seq))].sort((a, b) => a - b);
  for (const seq of ids) {
    const m = meta.get(seq) || { seq, sessionId: opts.sessionId, turnId: opts.turnId || turnId, type: "event" };
    lines.push("evidence_event " + seq + " " + receiptToken(m.sessionId) + " " + receiptToken(m.turnId) + " " + receiptToken(m.type));
  }
  for (const r of refs) lines.push("evidence_ref " + r.role + " " + r.index + " " + r.seq);
  return lines;
}

export function formatReceipt(
  turnId: string,
  startedAt: number,
  endedAt: number,
  stopReason: string,
  edits: ReceiptEdit[],
  checks: ReceiptCheck[],
  done_contract?: DoneContract,
  opts?: ReceiptFormatOptions,
): string {
  const lines: string[] = [];
  lines.push("fleet-gate-receipt v1");
  lines.push("turn " + receiptToken(turnId || "-"));
  lines.push("started_at " + receiptToken(startedAt));
  lines.push("ended_at " + receiptToken(endedAt));
  lines.push("stop " + receiptToken(stopReason || "-"));
  if (opts?.checkAvailable !== undefined) lines.push("check_available " + (opts.checkAvailable ? "yes" : "no"));
  if (opts?.step) {
    const step = opts.step;
    if (step.kind === "continuation") {
      lines.push(
        "step continuation " + step.index + " " + step.max + " " + receiptToken(step.fromTurnId) + " " + receiptToken(step.label, 400),
      );
    } else {
      lines.push(
        "step repair " +
          step.attempt +
          " " +
          step.max +
          " " +
          receiptToken(step.fromTurnId) +
          " " +
          receiptCommand(step.failure.command) +
          " " +
          (step.failure.exitCode === null ? "-" : receiptToken(step.failure.exitCode)) +
          " " +
          receiptToken(step.failure.outputTail || "-", 1200),
      );
    }
  }
  if (opts?.repairGuard) lines.push("repair_guard " + receiptToken(opts.repairGuard, 400));
  if (opts?.sessionId) lines.push(...evidenceLines(turnId, edits, checks, done_contract, opts));
  if (done_contract) lines.push(...contractLines(done_contract));
  edits.forEach((e, i) => {
    if (e.approval || e.doorClass) {
      lines.push("approval edit " + i + " " + receiptToken(e.approval || "user_approval") + " " + receiptToken(e.doorClass || "-") + " " + receiptToken(e.doorReason || "-", 240));
    }
  });
  checks.forEach((c, i) => {
    if (c.approval || c.doorClass) {
      lines.push("approval check " + i + " " + receiptToken(c.approval || "user_approval") + " " + receiptToken(c.doorClass || "-") + " " + receiptToken(c.doorReason || "-", 240));
    }
  });
  const readOnly = opts?.readOnly || [];
  readOnly.forEach((r, i) => {
    lines.push("approval read_only " + i + " " + receiptToken(r.approval || "auto_approval") + " " + receiptToken(r.doorClass || "read-only") + " " + receiptToken(r.doorReason || r.rule || "-", 240));
  });
  readOnly.forEach((r, i) => {
    let line = "read_only " + i + " " + receiptToken(r.at) + " " + receiptToken(r.command, 400) + " " + receiptToken(r.rule || r.doorReason || "-", 240);
    if (r.exitCode !== undefined || r.outcome !== undefined) {
      line += " " + (r.exitCode === null || r.exitCode === undefined ? "-" : receiptToken(r.exitCode)) + " " + receiptToken(r.outcome || "unknown");
    }
    lines.push(line);
  });
  for (const e of edits) {
    let line = "edit " + receiptToken(e.at) + " " + receiptToken(e.path || "-") + " " + receiptToken(e.kind || "-");
    if (e.kind === "shell" || e.exitCode !== undefined || e.outcome !== undefined) {
      const exit = e.exitCode === null || e.exitCode === undefined ? "-" : receiptToken(e.exitCode);
      const outcome = e.outcome || (e.kind === "shell" ? "unknown" : "-");
      line += " " + exit + " " + receiptToken(outcome) + " " + (e.kind === "shell" ? receiptToken(e.command || "-", 400) : "-");
    }
    lines.push(line);
  }
  checks.forEach((c, i) => {
    lines.push("check " + receiptToken(c.at) + " " + (c.passed ? "pass" : "fail") + " " + receiptToken(c.exitCode === null ? "-" : c.exitCode) + " " + receiptCommand(c.command));
    if (c.outputTail !== undefined) {
      lines.push("check_output " + i + " " + receiptToken(c.outputTail || "-", 1200));
    }
  });
  return lines.join("\n") + "\n";
}

export type ParsedResult = { state: string; exitCode: number | null; at: number | null };

export type ParsedCriterion = {
  kind: string;
  target: string;
  text: string;
  baseline: ParsedResult;
  result: ParsedResult;
};

export type ParsedContract = { request: string; invalid: string; late?: boolean; criteria: ParsedCriterion[] };

export type ParsedEdit = { at: number; path: string; kind: string; approval?: string; doorClass?: string; doorReason?: string; exitCode?: number | null; outcome?: string; command?: string };
export type ParsedCheck = { at: number; passed: boolean; exitCode: number | null; command: string; approval?: string; doorClass?: string; doorReason?: string };

export type Parsed = {
  edits: ParsedEdit[];
  checks: ParsedCheck[];
  ended: boolean;
  contract: ParsedContract | null;
  evidence: EvidenceParse;
  readOnly: ReceiptReadOnly[];
  checkAvailable: boolean;
};

function parseResultFields(state: string, exitToken: string, atToken: string): ParsedResult {
  const exitNum = exitToken === "-" ? null : Number(exitToken);
  const atNum = atToken === "-" ? null : Number(atToken);
  return {
    state,
    exitCode: exitNum !== null && Number.isFinite(exitNum) ? exitNum : null,
    at: atNum !== null && Number.isFinite(atNum) ? atNum : null,
  };
}

export function decodeReceiptToken(token: string): string {
  try {
    return decodeURIComponent(token);
  } catch {
    return token;
  }
}

export function parseReceipt(text: string): Parsed {
  const out: Parsed = { edits: [], checks: [], ended: false, contract: null, evidence: emptyEvidenceParse(), readOnly: [], checkAvailable: false };
  const editApprovals = new Map<number, { approval: string; doorClass: string; doorReason: string }>();
  const checkApprovals = new Map<number, { approval: string; doorClass: string; doorReason: string }>();
  let malformedCriterion = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line === "fleet-gate-receipt v1") continue;
    const parts = line.split(" ");
    if (parseEvidenceLine(parts, out.evidence)) continue;
    if (parts[0] === "edit" && parts.length >= 4) {
      const at = Number(parts[1]);
      if (Number.isFinite(at)) {
        const exitTok = parts[4];
        const exitCode = exitTok === undefined || exitTok === "-" ? null : Number(exitTok);
        const outcome = parts[5] && parts[5] !== "-" ? parts[5] : "";
        const command = parts[6] && parts[6] !== "-" ? decodeReceiptToken(parts[6]) : "";
        out.edits.push({
          at,
          path: parts[2] === "-" ? "" : parts[2],
          kind: parts[3],
          ...(exitTok !== undefined ? { exitCode: Number.isFinite(exitCode as number) ? exitCode : null } : {}),
          ...(outcome ? { outcome } : {}),
          ...(command ? { command } : {}),
        });
      }
    } else if (parts[0] === "check" && parts.length >= 5) {
      const at = Number(parts[1]);
      const passed = parts[2] === "pass";
      const exitCode = parts[3] === "-" ? null : Number(parts[3]);
      const command = parts.slice(4).join(" ");
      if (Number.isFinite(at)) out.checks.push({ at, passed, exitCode: Number.isFinite(exitCode as number) ? exitCode : null, command });
    } else if (parts[0] === "contract_request" && parts.length >= 2) {
      out.contract = {
        request: parts.slice(1).join(" "),
        invalid: malformedCriterion ? "malformed criterion line" : out.contract?.invalid || "",
        ...(out.contract?.late ? { late: true } : {}),
        criteria: out.contract?.criteria || [],
      };
    } else if (parts[0] === "contract_late") {
      if (!out.contract) out.contract = { request: "", invalid: "", late: true, criteria: [] };
      out.contract.late = true;
    } else if (parts[0] === "contract_invalid") {
      if (!out.contract) out.contract = { request: "", invalid: "", criteria: [] };
      out.contract.invalid = parts.slice(1).join(" ") || "invalid done contract";
    } else if (parts[0] === "criterion") {
      if (!out.contract) {
        malformedCriterion = true;
        out.contract = { request: "", invalid: "malformed criterion line", criteria: [] };
      } else if (parts.length !== 11 || !/^\d+$/.test(parts[1])) {
        out.contract.invalid = out.contract.invalid || "malformed criterion line";
      } else {
        out.contract.criteria.push({
          kind: parts[2],
          target: parts[3],
          text: parts[4],
          baseline: parseResultFields(parts[5], parts[6], parts[7]),
          result: parseResultFields(parts[8], parts[9], parts[10]),
        });
      }
    } else if (parts[0] === "check_available" && parts.length === 2) {
      out.checkAvailable = parts[1] === "yes";
    } else if (parts[0] === "read_only" && parts.length >= 5 && /^\d+$/.test(parts[1])) {
      const idx = Number(parts[1]);
      const at = Number(parts[2]);
      const command = decodeReceiptToken(parts[3]);
      const rule = decodeReceiptToken(parts[4]);
      while (out.readOnly.length <= idx) out.readOnly.push({ command: "", rule: "", at: 0 });
      const exitCode = parts[5] === undefined || parts[5] === "-" ? null : Number(parts[5]);
      out.readOnly[idx] = {
        ...out.readOnly[idx],
        at: Number.isFinite(at) ? at : 0,
        command,
        rule,
        ...(parts[5] !== undefined ? { exitCode: Number.isFinite(exitCode as number) ? exitCode : null } : {}),
        ...(parts[6] && parts[6] !== "-" ? { outcome: parts[6] } : {}),
      };
    } else if (parts[0] === "approval" && parts[1] === "read_only" && parts.length >= 6 && /^\d+$/.test(parts[2])) {
      const idx = Number(parts[2]);
      while (out.readOnly.length <= idx) out.readOnly.push({ command: "", rule: "", at: 0 });
      out.readOnly[idx] = {
        ...out.readOnly[idx],
        approval: decodeReceiptToken(parts[3]),
        doorClass: decodeReceiptToken(parts[4]),
        doorReason: decodeReceiptToken(parts[5]),
      };
    } else if (parts[0] === "approval" && (parts[1] === "edit" || parts[1] === "check") && parts.length >= 6 && /^\d+$/.test(parts[2])) {
      const idx = Number(parts[2]);
      const info = {
        approval: decodeReceiptToken(parts[3]),
        doorClass: decodeReceiptToken(parts[4]),
        doorReason: decodeReceiptToken(parts[5]),
      };
      (parts[1] === "edit" ? editApprovals : checkApprovals).set(idx, info);
    } else if (parts[0] === "ended_at") {
      out.ended = true;
    } else if (parts[0] === "stop") {
      out.ended = true;
    }
  }
  for (const [idx, info] of editApprovals) {
    const edit = out.edits[idx];
    if (edit) Object.assign(edit, info);
  }
  for (const [idx, info] of checkApprovals) {
    const check = out.checks[idx];
    if (check) Object.assign(check, info);
  }
  return out;
}
