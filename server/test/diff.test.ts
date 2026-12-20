import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { lineDiff, predictAfter, previewForTool, toolCommand, toolPaths } from "../src/diff.ts";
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

test("a large fallback diff keeps a hunk marker when trimmed", () => {
  const before = Array.from({ length: 3000 }, (_, i) => "old " + i).join("\n");
  const after = Array.from({ length: 3000 }, (_, i) => "new " + i).join("\n");
  const d = lineDiff(before, after);
  assert.equal(d.truncated, true);
  assert.equal(d.additions, 3000);
  assert.equal(d.deletions, 3000);
  assert.ok(d.lines.length <= 601);
  assert.ok(d.lines.some((l) => l.t === "hunk"));
  assert.ok(d.lines.some((l) => l.text === "new 2999"));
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

test("tool input helpers keep server parsing rules", () => {
  assert.equal(toolPaths(null), null);
  assert.equal(toolPaths({ path: "", file_path: "src/a.ts" }), "src/a.ts");
  assert.equal(toolPaths({ path: 123, target: "t" }), "t");
  assert.equal(toolPaths(Object.assign(["x"], { path: "weird" })), null);
  assert.equal(toolCommand("echo hi"), "echo hi");
  assert.equal(toolCommand({ input: "pwd" }), "pwd");
  assert.equal(toolCommand({ command: "", cmd: "ls" }), "ls");
  assert.equal(toolCommand({ command: ["a", 1] }), "a 1");
  assert.equal(toolCommand({ argv: ["git", "status"] }), "git status");
  assert.equal(toolCommand({ commands: ["a", "b"] }), "a && b");
  assert.equal(toolCommand({ command: [], argv: ["x"] }), "");
});

test("previewForTool computes a diff preview for edits inside the workspace", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ws-"));
  fs.writeFileSync(path.join(root, "hello.txt"), "pong\n");
  const preview = previewForTool(root, { name: "write_file", kind: "edit", rawInput: { path: "hello.txt", content: "pong\nmore\n" }, rawOutput: undefined });
  assert.ok(preview);
  assert.equal(preview.path, "hello.txt");
  assert.equal(preview.additions, 1);
  assert.equal(preview.deletions, 0);
  assert.equal(preview.changed, true);
  assert.equal(preview.created, false);
  fs.writeFileSync(path.join(root, "crlf.txt"), "a\r\n");
  const crlf = previewForTool(root, { name: "write_file", kind: "edit", rawInput: { path: "crlf.txt", content: "a\n" }, rawOutput: undefined });
  assert.ok(crlf);
  assert.equal(crlf.changed, true, "a line-ending-only edit is still a change");
  const same = previewForTool(root, { name: "write_file", kind: "edit", rawInput: { path: "hello.txt", content: "pong\n" }, rawOutput: undefined });
  assert.ok(same);
  assert.equal(same.changed, false);
  assert.equal(same.additions, 0);
  const outside = previewForTool(root, { name: "write_file", kind: "edit", rawInput: { path: "../evil.txt", content: "x" }, rawOutput: undefined });
  assert.equal(outside, null);
  fs.writeFileSync(path.join(root, "big.txt"), "x".repeat(2_000_001));
  const big = previewForTool(root, { name: "write_file", kind: "edit", rawInput: { path: "big.txt", content: "y" }, rawOutput: undefined });
  assert.equal(big, null);
});

test("previewForTool refuses GitHub CLI secret paths before reading or snapshotting", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-gh-preview-"));
  fs.mkdirSync(path.join(root, ".config", "gh"), { recursive: true });
  fs.writeFileSync(path.join(root, ".config", "gh", "hosts.yml"), "github.com:\n  oauth_token: gho_example\n");
  let beforeCalls = 0;
  const preview = previewForTool(
    root,
    { name: "write_file", kind: "edit", rawInput: { path: ".config/gh/hosts.yml", content: "overwritten\n" } },
    () => {
      beforeCalls++;
    },
  );
  assert.equal(preview, null, "secret preview must be refused");
  assert.equal(beforeCalls, 0, "secret preview must not read or snapshot bytes");
});

test("resolveWithin rejects a symlinked directory escape even for new files", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ws-"));
  const root = path.join(base, "root");
  const outside = path.join(base, "outside");
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "secret.txt"), "secret");
  fs.symlinkSync(outside, path.join(root, "link"));
  assert.equal(resolveWithin(root, "link/secret.txt"), null);
  assert.equal(resolveWithin(root, "link/new.txt"), null);
  fs.mkdirSync(path.join(root, "real"));
  fs.symlinkSync(path.join(root, "real"), path.join(root, "alias"));
  const inside = resolveWithin(root, "alias/new.txt");
  assert.ok(inside && inside.startsWith(fs.realpathSync(root) + path.sep));
});

test("resolveWithin rejects a dangling symlink pointing outside the workspace", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ws-"));
  const root = path.join(base, "root");
  const outside = path.join(base, "outside");
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  fs.symlinkSync(path.join(outside, "new.txt"), path.join(root, "dangling"));
  assert.equal(resolveWithin(root, "dangling"), null);
  fs.symlinkSync(path.join(root, "inside-new.txt"), path.join(root, "inside-link"));
  assert.equal(resolveWithin(root, "inside-link"), path.join(fs.realpathSync(root), "inside-new.txt"));
});
