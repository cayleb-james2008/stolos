import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyTS, coreInfo, evaluateReceipt, formatReceipt, resolveCorePath } from "../src/gate.ts";
import type { DoneContract, DoneContractCriterion, DoneContractResult, ReceiptCheck, ReceiptEdit } from "../src/types.ts";

const edit = (at: number, p = "hello.txt"): ReceiptEdit => ({ at, path: p, kind: "edit" });
const check = (at: number, passed: boolean, exitCode: number | null = passed ? 0 : 1, command = "cat hello.txt"): ReceiptCheck => ({
  command,
  passed,
  exitCode,
  at,
});
const receipt = (edits: ReceiptEdit[], checks: ReceiptCheck[]): string => formatReceipt("turn_core", 1, 200, "end_turn", edits, checks);

const cases: Array<[string, string, string]> = [
  ["verified", receipt([edit(100)], [check(110, true)]), "VERIFIED"],
  ["edit after check", receipt([edit(100)], [check(90, true)]), "NEEDS_CHECK"],
  ["no check", receipt([edit(100)], []), "UNPROVEN"],
  ["failed", receipt([edit(100)], [check(110, false, 2)]), "FAILED"],
  ["later pass wins", receipt([edit(100)], [check(110, false, 1), check(120, true)]), "VERIFIED"],
  ["no edits no checks", receipt([], []), "NO_CHANGES"],
  ["no edits passing check", receipt([], [check(110, true, 0, "npm test")]), "CHECK_PASSED"],
  ["no edits newline write check", receipt([], [check(110, true, 0, "npm test\nrm -rf x")]), "NEEDS_CHECK"],
  ["no edits sed in-place check", receipt([], [check(110, true, 0, "sed 's/a/b/' -i f && npm test")]), "NEEDS_CHECK"],
  ["no edits build check", receipt([], [check(110, true, 0, "npm run build && npm test")]), "NEEDS_CHECK"],
  ["no edits git restore check", receipt([], [check(110, true, 0, "git checkout -- f && npm test")]), "NEEDS_CHECK"],
  ["no edits failing check", receipt([], [check(110, false, 1, "npm test")]), "CHECK_FAILED"],
  ["multiple edits, max timestamp", receipt([edit(100), edit(130, "b.txt")], [check(120, true), check(140, true)]), "VERIFIED"],
];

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
const contractReceipt = (
  criteria: DoneContractCriterion[],
  edits: ReceiptEdit[] = [edit(100)],
  checks: ReceiptCheck[] = [],
  invalid?: string,
): string => formatReceipt("turn_contract", 1, 200, "end_turn", edits, checks, contract(criteria, invalid));

const contractCases: Array<[string, string, string]> = [
  ["verified", contractReceipt([cc("report.txt says ready", checkEvidence, r("fail", 1, 90), r("pass", 0, 110))]), "VERIFIED"],
  [
    "bad patch passes generic check but fails real criterion",
    contractReceipt(
      [cc("report.txt says ready", checkEvidence, r("fail", 1, 90), r("fail", 1, 120))],
      [edit(100)],
      [check(110, true, 0, "node --test")],
    ),
    "NOT VERIFIED",
  ],
  ["missing baseline", contractReceipt([cc("report.txt says ready", checkEvidence, r("missing"), r("pass", 0, 110))]), "INCONCLUSIVE"],
  ["baseline after first edit", contractReceipt([cc("report.txt says ready", checkEvidence, r("fail", 1, 100), r("pass", 0, 110))]), "INCONCLUSIVE"],
  ["result before last edit", contractReceipt([cc("report.txt says ready", checkEvidence, r("fail", 1, 90), r("pass", 0, 100))]), "INCONCLUSIVE"],
  ["result unmapped", contractReceipt([cc("report.txt says ready", checkEvidence, r("fail", 1, 90), r("missing"))]), "INCONCLUSIVE"],
  ["command could not run", contractReceipt([cc("report.txt says ready", checkEvidence, r("error"), r("error"))]), "INCONCLUSIVE"],
  [
    "check result missing exit code",
    contractReceipt([cc("report.txt says ready", checkEvidence, r("fail", 1, 90), r("pass", null, 110))]),
    "INCONCLUSIVE",
  ],
  [
    "malformed criterion line",
    contractReceipt([cc("report.txt says ready", checkEvidence, r("fail", 1, 90), r("pass", 0, 110))]).replace(/^criterion .*$/m, "criterion 0 check truncated"),
    "NEEDS_CHECK",
  ],
  ["zero edits with valid contract", contractReceipt([cc("report.txt says ready", checkEvidence, r("pass", 0, 90), r("pass", 0, 110))], []), "NOT VERIFIED"],
  ["invalid contract", contractReceipt([], [edit(100)], [], "done_contract needs one to three criteria"), "NEEDS_CHECK"],
  [
    "outside delete approved one-way",
    formatReceipt("turn_oneway", 1, 200, "end_turn", [
      {
        at: 100,
        path: null,
        kind: "shell",
        approval: "user_approval",
        doorClass: "one-way",
        doorReason: "Shell delete cannot be undone automatically and may target files outside the workspace.",
        exitCode: 0,
        outcome: "ok",
        command: "rm -- ../outside-keep.txt",
      },
    ], []),
    "DONE",
  ],
  [
    "failed outside delete approved one-way",
    formatReceipt("turn_oneway_fail", 1, 200, "end_turn", [
      {
        at: 100,
        path: null,
        kind: "shell",
        approval: "user_approval",
        doorClass: "one-way",
        doorReason: "Shell delete cannot be undone automatically and may target files outside the workspace.",
        exitCode: 1,
        outcome: "failed",
        command: "rm -- ../outside-keep.txt",
      },
    ], []),
    "NOT VERIFIED",
  ],
  [
    "shell edit missing exit status is not DONE",
    formatReceipt("turn_oneway_unknown", 1, 200, "end_turn", [
      {
        at: 100,
        path: null,
        kind: "shell",
        approval: "user_approval",
        doorClass: "one-way",
        doorReason: "Shell delete cannot be undone automatically and may target files outside the workspace.",
      },
    ], []),
    "UNPROVEN",
  ],
  [
    "one-way delete followed by passing check stays strict",
    formatReceipt("turn_oneway_check", 1, 200, "end_turn", [
      {
        at: 100,
        path: null,
        kind: "shell",
        approval: "user_approval",
        doorClass: "one-way",
        doorReason: "Shell delete cannot be undone automatically and may target files outside the workspace.",
        exitCode: 0,
        outcome: "ok",
        command: "rm -- ../outside-keep.txt",
      },
    ], [check(110, true)]),
    "VERIFIED",
  ],
  [
    "late contract runs against the final edit",
    formatReceipt("turn_late_contract", 1, 200, "end_turn", [edit(100)], [check(120, true, 0, "test -f ready.txt")], {
      request: "Create ready.txt.",
      recordedAt: 5,
      late: true,
      criteria: [cc("ready.txt exists", { kind: "check", command: "test -f ready.txt" }, r("missing"), r("pass", 0, 120))],
    }),
    "VERIFIED",
  ],
  [
    "mixed reversible edit and one-way delete with nothing to check",
    formatReceipt("turn_mixed_done", 1, 200, "end_turn", [
      edit(100),
      {
        at: 110,
        path: null,
        kind: "shell",
        approval: "user_approval",
        doorClass: "one-way",
        doorReason: "Shell delete cannot be undone automatically and may target files outside the workspace.",
        exitCode: 0,
        outcome: "ok",
        command: "rm -- ../outside-keep.txt",
      },
    ], []),
    "DONE",
  ],
  [
    "mixed reversible edit and one-way delete with a check available stays neutral",
    formatReceipt("turn_mixed_check", 1, 200, "end_turn", [
      edit(100),
      {
        at: 110,
        path: null,
        kind: "shell",
        approval: "user_approval",
        doorClass: "one-way",
        doorReason: "Shell delete cannot be undone automatically and may target files outside the workspace.",
        exitCode: 0,
        outcome: "ok",
        command: "rm -- ../outside-keep.txt",
      },
    ], [], undefined, { checkAvailable: true }),
    "NEEDS_CHECK",
  ],
  [
    "successful unknown one-way shell command with nothing to check",
    formatReceipt("turn_unknown_shell", 1, 200, "end_turn", [
      {
        at: 100,
        path: null,
        kind: "shell",
        approval: "user_approval",
        doorClass: "one-way",
        doorReason: "Shell command cannot be classified as safe and reversible.",
        exitCode: 0,
        outcome: "ok",
        command: "python3 mystery.py",
      },
    ], []),
    "DONE",
  ],
  [
    "artifact changed",
    contractReceipt([cc("screenshot exists", { kind: "artifact", path: "shot.png" }, r("absent", null, 90), r("pass", null, 110))]),
    "VERIFIED",
  ],
  [
    "artifact unchanged",
    contractReceipt([cc("screenshot exists", { kind: "artifact", path: "shot.png" }, r("exists", null, 90), r("fail", null, 110))]),
    "NOT VERIFIED",
  ],
];

const expectedCore = process.env.FLEET_IDE_RATTLE_CORE || path.resolve(import.meta.dirname, "../../core/build/fleet-gate");

function fakeGate(body: string): { root: string; fake: string; tmp: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-gate-fb-"));
  const fake = path.join(root, "fleet-gate");
  fs.writeFileSync(fake, "#!/bin/sh\n" + body);
  fs.chmodSync(fake, 0o755);
  return { root, fake, tmp: path.join(root, "tmp") };
}

function assertGateFallback(text: string, fake: string, tmp: string, name: string): void {
  const mirror = classifyTS(text);
  const res = evaluateReceipt(text, { dir: tmp, env: { ...process.env, FLEET_IDE_RATTLE_CORE: fake } });
  assert.equal(res.source, "ts", name + " source");
  assert.equal(res.verdict, mirror.verdict, name + " verdict comes from TS mirror");
  assert.equal(res.summary, mirror.summary, name + " reason/summary comes from TS mirror");
  assert.equal(res.coreHash, undefined, name + " has no core hash on fallback");
  assert.equal(res.receiptText, text, name + " keeps the original receipt");
  assert.doesNotMatch(res.summary, /BOGUS|MAYBE|lowercase/i, name + " bogus kernel output never leaks");
}

test("core path resolves beside the project even when the folder name is not ASCII", () => {
  assert.equal(resolveCorePath(), expectedCore);
  assert.equal(coreInfo().exists, fs.existsSync(expectedCore));
});

test("the built Rattle core agrees with the TypeScript mirror on the verdict table", { skip: !fs.existsSync(expectedCore) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-core-"));
  try {
    for (const [name, text, expected] of cases) {
      const mirror = classifyTS(text).verdict;
      assert.equal(mirror, expected, name + " mirror");
      const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
      assert.equal(res.source, "rattle", name + " source");
      assert.equal(res.verdict, expected, name + " core");
      assert.match(res.summary, /\S/, name + " summary");
      assert.ok(res.coreHash && res.coreHash.length >= 8, name + " hash");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("check-only and failed check summaries name the check in the TS mirror and Rattle core", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-check-summary-"));
  try {
    const samples: Array<[string, string, string]> = [
      ["pass only", receipt([], [check(110, true, 0, "npm test")]), "Check passed: `npm test`."],
      ["fail only", receipt([], [check(110, false, 1, "npm test")]), "Check failed: `npm test` did not pass."],
      ["fail after edit", receipt([edit(100)], [check(110, false, 1, "npm test")]), "The command `npm test` failed."],
    ];
    for (const [name, text, expected] of samples) {
      const mirror = classifyTS(text);
      assert.equal(mirror.summary, expected, name + " mirror summary");
      const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
      if (coreInfo().exists) assert.equal(res.source, "rattle", name + " core source");
      assert.equal(res.summary, expected, name + " summary");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("one-way approval without a check names the tier in the TS mirror and Rattle core", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-oneway-note-"));
  try {
    const oneWay = {
      at: 100,
      path: null,
      kind: "shell" as const,
      approval: "user_approval" as const,
      doorClass: "one-way" as const,
      doorReason: "Shell command cannot be classified as safe and reversible.",
      exitCode: 0,
      outcome: "ok" as const,
      command: "make deploy",
    };
    const text = formatReceipt("turn_oneway_note", 1, 200, "end_turn", [oneWay], [], undefined, { checkAvailable: true });
    const mirror = classifyTS(text);
    assert.equal(mirror.verdict, "NEEDS_CHECK");
    assert.equal(mirror.summary, "One-way change approved; no check ran after the last edit.");
    const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
    if (coreInfo().exists) assert.equal(res.source, "rattle");
    assert.equal(res.verdict, "NEEDS_CHECK");
    assert.equal(res.summary, mirror.summary);
    const unknownText = formatReceipt("turn_oneway_unknown", 1, 200, "end_turn", [{ ...oneWay, exitCode: null, outcome: "unknown" as const }], [], undefined, { checkAvailable: true });
    const unknownMirror = classifyTS(unknownText);
    assert.equal(unknownMirror.verdict, "NEEDS_CHECK");
    assert.equal(unknownMirror.summary, "No check ran after the last edit.");
    const unknownRes = evaluateReceipt(unknownText, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
    if (coreInfo().exists) assert.equal(unknownRes.source, "rattle");
    assert.equal(unknownRes.verdict, unknownMirror.verdict);
    assert.equal(unknownRes.summary, unknownMirror.summary);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the built Rattle core and TypeScript mirror agree on every done-contract verdict", { skip: !fs.existsSync(expectedCore) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-contract-parity-"));
  try {
    for (const [name, text, expected] of contractCases) {
      const mirror = classifyTS(text).verdict;
      const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
      assert.equal(res.source, "rattle", "contract core source for \"" + name + "\"");
      assert.equal(
        res.verdict,
        mirror,
        "contract parity mismatch for \"" + name + "\": Rattle=" + res.verdict + " mirror=" + mirror + " expected=" + expected,
      );
      assert.equal(mirror, expected, "contract mirror expected verdict for \"" + name + "\" (got " + mirror + ")");
      assert.equal(res.verdict, expected, "contract core expected verdict for \"" + name + "\" (got " + res.verdict + ")");
      assert.match(res.summary, /\S/, name + " summary");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("gate bridge accepts the new contract verdicts from the kernel", () => {
  for (const [verdict, summary] of [
    ["NOT VERIFIED", "Done contract not verified: criterion failed."],
    ["INCONCLUSIVE", "Done contract inconclusive: missing baseline."],
  ] as const) {
    const f = fakeGate("echo " + verdict + "\necho '" + summary + "'\nexit 0\n");
    try {
      const res = evaluateReceipt(receipt([edit(100)], [check(110, true)]), {
        dir: f.tmp,
        env: { ...process.env, FLEET_IDE_RATTLE_CORE: f.fake },
      });
      assert.equal(res.source, "rattle", verdict + " source");
      assert.equal(res.verdict, verdict);
      assert.equal(res.summary, summary);
    } finally {
      fs.rmSync(f.root, { recursive: true, force: true });
    }
  }
});

// B13: every failure mode falls back honestly to the TS mirror, never to bogus kernel output.
test("gate timeout falls back to the TS mirror after the 8s bound", { timeout: 20000 }, () => {
  const f = fakeGate("exec sleep 10\n");
  try {
    const started = Date.now();
    assertGateFallback(receipt([edit(100)], [check(110, true)]), f.fake, f.tmp, "timeout");
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 7000 && elapsed < 15000, "timeout waited for the existing 8s bound (elapsed " + elapsed + " ms)");
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test("gate non-zero exit falls back to the TS mirror even with valid-looking stdout", () => {
  const f = fakeGate("echo VERIFIED\necho 'BOGUS nonzero exit'\nexit 1\n");
  try {
    const text = receipt([edit(100)], [check(110, false, 2)]);
    assertGateFallback(text, f.fake, f.tmp, "non-zero exit");
    assert.equal(classifyTS(text).verdict, "FAILED");
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test("gate malformed stdout falls back to the TS mirror", () => {
  for (const [name, body] of [
    ["unknown verdict", "echo MAYBE\necho 'BOGUS verdict'\nexit 0\n"],
    ["wrong case verdict", "echo verified\necho 'BOGUS lowercase'\nexit 0\n"],
    ["empty stdout", ":\nexit 0\n"],
  ] as const) {
    const f = fakeGate(body);
    try {
      assertGateFallback(receipt([edit(100)], [check(110, true)]), f.fake, f.tmp, name);
    } finally {
      fs.rmSync(f.root, { recursive: true, force: true });
    }
  }
});

test("failed shell summary names the command in the TS mirror and Rattle core", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-shell-summary-"));
  try {
    const cases: Array<[string, string]> = [
      ["false", "The command `false` failed. The edit is still applied."],
      ["rm -- ../outside-keep.txt", "The command `rm -- ../outside-keep.txt` failed. The edit is still applied."],
      ["echo x > partial.txt; exit 1", "The command `echo x > partial.txt; exit 1` failed. The edit is still applied."],
    ];
    for (const [command, expected] of cases) {
      const text = formatReceipt("turn_shell_fail", 1, 200, "end_turn", [
        { at: 100, path: null, kind: "shell", exitCode: 1, outcome: "failed", command },
      ], []);
      const mirror = classifyTS(text);
      assert.equal(mirror.verdict, "NOT VERIFIED", command + " mirror verdict");
      assert.equal(mirror.summary, expected, command + " mirror summary");
      const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
      if (coreInfo().exists) assert.equal(res.source, "rattle", command + " core source");
      assert.equal(res.verdict, "NOT VERIFIED", command + " verdict");
      assert.equal(res.summary, expected, command + " summary");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("gate malformed request (bad receipt) falls back to the TS mirror", () => {
  const f = fakeGate(
    "echo invoked > \"$(dirname \"$0\")/invoked\"\n" +
      "if ! grep -q '^fleet-gate-receipt v1$' \"$1\"; then echo 'BOGUS bad request' >&2; exit 2; fi\n" +
      "echo VERIFIED\nexit 0\n",
  );
  try {
    const bad = "not a receipt\n";
    assertGateFallback(bad, f.fake, f.tmp, "malformed request");
    assert.equal(fs.existsSync(path.join(f.root, "invoked")), true, "the malformed receipt reached the kernel");
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
