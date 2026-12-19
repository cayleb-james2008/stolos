import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lineDiff, predictAfter, previewForTool } from "../src/diff.ts";
import { resolveWithin } from "../src/util.ts";

test("line diff counts additions and deletions", () => {
  const d = lineDiff("a\nb\nc\n", "a\nB\nc\nd\n");
  assert.equal(d.additions, 2);
  assert.equal(d.deletions, 1);
  assert.equal(d.lines.filter((l) => l.t === "ctx").length, 2);
});

test("line diff handles empty inputs", () => {
  assert.deepEqual(lineDiff("", "").lines, []);
  assert.equal(lineDiff("", "x\n").additions, 1);
  assert.equal(lineDiff("x\n", "").deletions, 1);
});

test("predictAfter applies old/new pairs and whole content", () => {
  assert.equal(predictAfter("hello world", { old_string: "world", new_string: "fleet" }), "hello fleet");
  assert.equal(predictAfter("a", { path: "x", content: "fresh" }), "fresh");
  assert.equal(predictAfter("a\nb", { edits: [{ oldText: "a", newText: "A" }, { oldText: "b", newText: "B" }] }), "A\nB");
});

test("resolveWithin confines paths to the workspace root", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ws-"));
  fs.writeFileSync(path.join(root, "ok.txt"), "ok");
  assert.ok(resolveWithin(root, "ok.txt"));
  assert.equal(resolveWithin(root, "../outside.txt"), null);
  assert.equal(resolveWithin(root, "/etc/passwd"), null);
});

test("previewForTool computes a diff preview for edits inside the workspace", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ws-"));
  fs.writeFileSync(path.join(root, "hello.txt"), "pong\n");
  const preview = previewForTool(root, { name: "write_file", kind: "edit", rawInput: { path: "hello.txt", content: "pong\nmore\n" }, rawOutput: undefined });
  assert.ok(preview);
  assert.equal(preview.path, "hello.txt");
  assert.equal(preview.additions, 1);
  assert.equal(preview.deletions, 0);
  const outside = previewForTool(root, { name: "write_file", kind: "edit", rawInput: { path: "../evil.txt", content: "x" }, rawOutput: undefined });
  assert.equal(outside, null);
});
