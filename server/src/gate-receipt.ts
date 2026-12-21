import type { DoneContract, DoneContractResult, ReceiptCheck, ReceiptEdit } from "./types.ts";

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

export function formatReceipt(
  turnId: string,
  startedAt: number,
  endedAt: number,
  stopReason: string,
  edits: ReceiptEdit[],
  checks: ReceiptCheck[],
  done_contract?: DoneContract,
): string {
  const lines: string[] = [];
  lines.push("fleet-gate-receipt v1");
  lines.push("turn " + receiptToken(turnId || "-"));
  lines.push("started_at " + receiptToken(startedAt));
  lines.push("ended_at " + receiptToken(endedAt));
  lines.push("stop " + receiptToken(stopReason || "-"));
  if (done_contract) lines.push(...contractLines(done_contract));
  for (const e of edits) {
    lines.push("edit " + receiptToken(e.at) + " " + receiptToken(e.path || "-") + " " + receiptToken(e.kind || "-"));
  }
  for (const c of checks) {
    lines.push("check " + receiptToken(c.at) + " " + (c.passed ? "pass" : "fail") + " " + receiptToken(c.exitCode === null ? "-" : c.exitCode) + " " + receiptCommand(c.command));
  }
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

export type ParsedContract = { request: string; invalid: string; criteria: ParsedCriterion[] };

export type Parsed = {
  edits: Array<{ at: number; path: string; kind: string }>;
  checks: Array<{ at: number; passed: boolean; exitCode: number | null; command: string }>;
  ended: boolean;
  contract: ParsedContract | null;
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
  const out: Parsed = { edits: [], checks: [], ended: false, contract: null };
  let malformedCriterion = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line === "fleet-gate-receipt v1") continue;
    const parts = line.split(" ");
    if (parts[0] === "edit" && parts.length >= 4) {
      const at = Number(parts[1]);
      if (Number.isFinite(at)) out.edits.push({ at, path: parts[2] === "-" ? "" : parts[2], kind: parts[3] });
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
        criteria: out.contract?.criteria || [],
      };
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
    } else if (parts[0] === "ended_at") {
      out.ended = true;
    } else if (parts[0] === "stop") {
      out.ended = true;
    }
  }
  return out;
}
