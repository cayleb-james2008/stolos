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

test("core path resolves beside the project even when the folder name is not ASCII", () => {
  assert.equal(resolveCorePath(), expectedCore);
  assert.equal(coreInfo().exists, fs.existsSync(expectedCore));
});

test("the built Rattle core agrees with the TypeScript mirror on the verdict table", { skip: !fs.existsSync(expectedCore) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-core-"));
  for (const [name, text, expected] of cases) {
    const mirror = classifyTS(text).verdict;
    assert.equal(mirror, expected, name + " mirror");
    const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
    assert.equal(res.source, "rattle", name + " source");
    assert.equal(res.verdict, expected, name + " core");
    assert.match(res.summary, /\S/, name + " summary");
    assert.ok(res.coreHash && res.coreHash.length >= 8, name + " hash");
  }
});
