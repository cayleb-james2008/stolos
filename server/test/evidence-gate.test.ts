import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyTS, evaluateReceipt, formatReceipt, resolveCorePath } from "../src/gate.ts";
import type { DoneContract, DoneContractCriterion, DoneContractResult, ReceiptCheck, ReceiptEdit } from "../src/types.ts";

const edit = (at: number, p = "hello.txt"): ReceiptEdit => ({ at, path: p, kind: "edit" });
const check = (at: number, passed: boolean, exitCode: number | null = passed ? 0 : 1, command = "cat hello.txt"): ReceiptCheck => ({
  command,
  passed,
  exitCode,
  at,
});
const r = (state: DoneContractResult["state"], exitCode: number | null = null, at: number | null = null): DoneContractResult => ({ state, exitCode, at });
const cc = (
  criterion: string,
  evidence: DoneContractCriterion["evidence"],
  baseline: DoneContractResult,
  result: DoneContractResult,
): DoneContractCriterion => ({ criterion, evidence, baseline, result });
const contract = (criteria: DoneContractCriterion[], invalid?: string): DoneContract => ({
  request: "Write report.txt with the word ready.",
  criteria,
  recordedAt: 1,
  ...(invalid ? { invalid } : {}),
});
const checkEvidence = { kind: "check" as const, command: "grep -qx ready report.txt" };
const receipt = (edits: ReceiptEdit[], checks: ReceiptCheck[]): string => formatReceipt("turn_core", 1, 200, "end_turn", edits, checks);
const expectedCore = process.env.FLEET_IDE_RATTLE_CORE || path.resolve(import.meta.dirname, "../../core/build/fleet-gate");

const ledgerMeta = (seq: number, type: string, sessionId = "ses_ledger", turnId = "turn_ledger") => ({ seq, sessionId, turnId, type });
const ledgerEdit: ReceiptEdit = { ...edit(100), eventSeq: 11, approvalEventSeq: 10 };
const ledgerCheck: ReceiptCheck = { ...check(110, true), eventSeq: 12 };
const ledgerContract = (): DoneContract =>
  contract([cc("report.txt says ready", checkEvidence, { ...r("fail", 1, 90), eventSeq: 13 }, { ...r("pass", 0, 110), eventSeq: 12 })]);
const ledgerReceipt = (): string =>
  formatReceipt("turn_ledger", 1, 200, "end_turn", [ledgerEdit], [ledgerCheck], ledgerContract(), {
    sessionId: "ses_ledger",
    turnId: "turn_ledger",
    evidence: [
      ledgerMeta(10, "permission.resolved"),
      ledgerMeta(11, "tool.update"),
      ledgerMeta(12, "tool.update"),
      ledgerMeta(13, "done_contract"),
    ],
  });

const evidenceCases: Array<[string, string, string]> = [
  [
    "missing referenced ID",
    ledgerReceipt().replace(/^evidence_ref edit 0 11$/m, "evidence_ref edit 0 999"),
    "Evidence event 999 is missing: no replay event resolves it.",
  ],
  [
    "foreign session",
    ledgerReceipt().replace(/^evidence_event 11 ses_ledger turn_ledger /m, "evidence_event 11 ses_other turn_ledger "),
    "Evidence event 11 is foreign: it is not from this session.",
  ],
  [
    "foreign turn",
    ledgerReceipt().replace(/^evidence_event 11 ses_ledger turn_ledger /m, "evidence_event 11 ses_ledger turn_other "),
    "Evidence event 11 is foreign: it is not from this turn.",
  ],
  [
    "duplicate event ID",
    ledgerReceipt().replace(/^(evidence_ref edit 0 11)$/m, "evidence_event 11 ses_ledger turn_ledger tool.update\n$1"),
    "Evidence event 11 is duplicated: two replay events claim this ID.",
  ],
  [
    "unreferenced event ID",
    ledgerReceipt().replace(/^evidence_ref edit 0 11\n/m, ""),
    "Evidence event 11 is unreferenced: no receipt item points to it.",
  ],
  [
    "malformed non-numeric event ID",
    ledgerReceipt().replace(/^evidence_event 11 /m, "evidence_event abc "),
    "Evidence event line is malformed: expected ID, session, turn and type.",
  ],
  [
    "malformed zero event ID",
    ledgerReceipt().replace(/^evidence_event 11 /m, "evidence_event 0 "),
    "Evidence event 0 is malformed: expected ID, session, turn and type.",
  ],
  [
    "malformed evidence reference",
    ledgerReceipt().replace(/^evidence_ref edit 0 11$/m, "evidence_ref edit 0 zero"),
    "Evidence reference is malformed: expected role, index and ID.",
  ],
  [
    "malformed session line",
    ledgerReceipt().replace(/^session ses_ledger$/m, "session ses_ledger extra"),
    "Evidence session line is malformed.",
  ],
  [
    "malformed turn line",
    ledgerReceipt().replace(/^turn turn_ledger$/m, "turn turn_ledger extra"),
    "Evidence turn line is malformed.",
  ],
  [
    "malformed ledger version",
    ledgerReceipt().replace(/^evidence_ledger v1$/m, "evidence_ledger v2"),
    "Evidence ledger version is unsupported: expected evidence_ledger v1.",
  ],
  [
    "stripped event and ref lines",
    ledgerReceipt().split("\n").filter((line) => !line.startsWith("evidence_event ") && !line.startsWith("evidence_ref ")).join("\n"),
    "Evidence reference edit 0 is missing.",
  ],
  [
    "zero-reference ledger with items",
    formatReceipt(
      "turn_ledger",
      1,
      200,
      "end_turn",
      [edit(100)],
      [check(110, true)],
      contract([cc("report.txt says ready", checkEvidence, r("fail", 1, 90), r("pass", 0, 110))]),
      { sessionId: "ses_ledger" },
    ),
    "Evidence reference edit 0 is missing.",
  ],
  [
    "out-of-range reference",
    ledgerReceipt().replace(/^(evidence_ref baseline 0 13)$/m, "evidence_ref edit 9 12\n$1"),
    "Evidence reference edit 9 is out of range.",
  ],
  [
    "duplicate role and index reference",
    ledgerReceipt().replace(/^(evidence_ref baseline 0 13)$/m, "evidence_ref edit 0 12\n$1"),
    "Evidence reference edit 0 is duplicated.",
  ],
  [
    "missing baseline reference",
    ledgerReceipt().replace(/^evidence_ref baseline 0 13\n/m, "").replace(/^evidence_event 13 .*\n/m, ""),
    "Evidence reference baseline 0 is missing.",
  ],
  [
    "missing result reference",
    ledgerReceipt().replace(/^evidence_ref result 0 12\n/m, ""),
    "Evidence reference result 0 is missing.",
  ],
];

test("new evidence receipts resolve in the same session and turn; legacy receipts stay unchanged", () => {
  const text = ledgerReceipt();
  assert.match(text, /^evidence_ledger v1$/m);
  assert.match(text, /^session ses_ledger$/m);
  assert.match(text, /^evidence_event 10 ses_ledger turn_ledger permission.resolved$/m);
  assert.match(text, /^evidence_ref edit_approval 0 10$/m);
  assert.equal(classifyTS(text).verdict, "VERIFIED");
  if (fs.existsSync(expectedCore)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ledger-"));
    try {
      const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
      assert.equal(res.source, "rattle");
      assert.equal(res.verdict, "VERIFIED");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const legacy = receipt([edit(100)], [check(110, true)]);
  assert.doesNotMatch(legacy, /^evidence_/m, "legacy receipts keep the old v1 lines only");
  assert.equal(classifyTS(legacy).verdict, "VERIFIED");
});

test("tampered evidence IDs fail in both the TS mirror and Rattle with the ID and reason", { skip: !fs.existsSync(expectedCore) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ledger-bad-"));
  try {
    for (const [name, text, summary] of evidenceCases) {
      const mirror = classifyTS(text);
      assert.equal(mirror.verdict, "INCONCLUSIVE", name + " mirror verdict");
      assert.equal(mirror.summary, summary, name + " mirror summary");
      const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
      assert.equal(res.source, "rattle", name + " rattle source");
      assert.equal(res.verdict, "INCONCLUSIVE", name + " rattle verdict");
      assert.equal(res.summary, summary, name + " rattle summary");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

