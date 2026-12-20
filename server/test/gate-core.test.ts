import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyTS, coreInfo, evaluateReceipt, formatReceipt, resolveCorePath } from "../src/gate.ts";
import type { ReceiptCheck, ReceiptEdit } from "../src/types.ts";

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
  ["no check", receipt([edit(100)], []), "NEEDS_CHECK"],
  ["failed", receipt([edit(100)], [check(110, false, 2)]), "FAILED"],
  ["later pass wins", receipt([edit(100)], [check(110, false, 1), check(120, true)]), "VERIFIED"],
  ["no edits", receipt([], [check(110, true)]), "NO_CHANGES"],
  ["multiple edits, max timestamp", receipt([edit(100), edit(130, "b.txt")], [check(120, true), check(140, true)]), "VERIFIED"],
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
