import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractPassed, isCheckCommand, isCheckTool, isMutatingCommand, isSecretWorkspacePath, isMutationTool } from "../src/tools.ts";

test("isCheckCommand accepts verification commands, including ordinary wrappers", () => {
  for (const cmd of [
    "node check.mjs",
    "node --test server/test/*.test.ts",
    "npm test",
    "npm run build",
    "pnpm lint",
    "npx tsc --noEmit",
    "pytest -q",
    "cargo test",
    "go test ./...",
    "make test",
    "test -f hello.txt",
    "[ -f hello.txt ] && echo ok",
    "timeout 30 npm test",
    "FOO=1 npm run test",
    "cd sub && npm test",
    "git diff --check",
    "git diff --exit-code",
    "bash scripts/verify.sh",
    "npm test > /dev/null",
    "npm test 2>&1",
  ]) {
    assert.equal(isCheckCommand(cmd), true, cmd);
  }
});

test("isCheckCommand rejects inspection, navigation and mutation commands", () => {
  for (const cmd of [
    "",
    "cat hello.txt",
    "ls -la",
    "pwd",
    "echo ok",
    "printf hi",
    "rg pattern src",
    "grep -q pong hello.txt",
    "find . -name '*.ts'",
    "git status",
    "git diff",
    "git log --oneline -5",
    "sed -n '1,20p' file.txt",
    "cat a | grep b",
    "cd sub",
    "rm -rf tmp",
    "echo hi > out.txt",
    "echo hi >> out.txt",
    "sed -i 's/a/b/' file.txt",
    "npm install",
    "npm ci",
    "pnpm add left-pad",
    "tee log.txt",
    "ls && cat hello.txt",
    "npm test > test.log",
    "cat a && rm b",
  ]) {
    assert.equal(isCheckCommand(cmd), false, cmd);
  }
});

test("isMutatingCommand flags shell writes and leaves inspections alone", () => {
  for (const cmd of ["echo hi > out.txt", "rm -rf tmp", "npm install", "sed -i 's/a/b/' file", "cp a b", "node --test > log.txt"]) {
    assert.equal(isMutatingCommand(cmd), true, cmd);
  }
  for (const cmd of ["cat hello.txt", "node --test", "npm test", "git status", "npm test 2>&1"]) {
    assert.equal(isMutatingCommand(cmd), false, cmd);
  }
});

test("isCheckTool requires an execute tool running a verification command", () => {
  assert.equal(isCheckTool({ toolCallId: "a", kind: "execute", status: "completed", rawInput: { command: "node --test" } }), true);
  assert.equal(isCheckTool({ toolCallId: "a", kind: "execute", status: "completed", rawInput: { command: "cat hello.txt" } }), false);
  assert.equal(isCheckTool({ toolCallId: "a", kind: "edit", status: "completed", rawInput: { path: "x", command: "npm test" } }), false);
  assert.equal(isCheckTool({ toolCallId: "a", kind: "execute", name: "run_tests", status: "completed", rawInput: {} }), true);
  assert.equal(isCheckTool({ toolCallId: "a", kind: "execute", name: "shell", status: "completed", rawInput: {} }), false);
});

test("extractPassed respects exit codes and tool status", () => {
  assert.equal(extractPassed({ toolCallId: "a", status: "completed", rawOutput: { exit_code: 0 } }, 0), true);
  assert.equal(extractPassed({ toolCallId: "a", status: "completed", rawOutput: { exit_code: 1 } }, 1), false);
  assert.equal(extractPassed({ toolCallId: "a", status: "failed" }, null), false);
  assert.equal(extractPassed({ toolCallId: "a", status: "completed" }, null), true);
  assert.equal(
    extractPassed(
      { toolCallId: "a", status: "completed", content: [{ type: "content", content: { type: "text", text: "Command exited with non-zero status" } }] },
      null,
    ),
    false,
  );
  assert.equal(
    extractPassed(
      { toolCallId: "a", status: "completed", content: [{ type: "content", content: { type: "text", text: "finished with exit code 2" } }] },
      null,
    ),
    false,
  );
});

test("isSecretWorkspacePath blocks dotenv files, key stores and credential files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-secret-"));
  fs.mkdirSync(path.join(root, ".git"));
  fs.writeFileSync(path.join(root, ".gitignore"), "node_modules\n");
  const blocked = [
    ".env",
    ".env.local",
    ".env.example",
    "config/.pem",
    "keys/server.key",
    "deploy/credentials.json",
    ".ssh/id_ed25519",
    ".aws/credentials",
    ".npmrc",
  ];
  for (const rel of blocked) {
    assert.equal(isSecretWorkspacePath(root, path.join(root, rel)), true, rel);
  }
  for (const rel of [".gitignore", ".git/config", "src/index.ts", "README.md", "docs/key-notes.md"]) {
    assert.equal(isSecretWorkspacePath(root, path.join(root, rel)), false, rel);
  }
});

test("isMutationTool still classifies edit tools", () => {
  assert.equal(isMutationTool({ toolCallId: "a", kind: "edit", status: "completed" }), true);
  assert.equal(isMutationTool({ toolCallId: "a", kind: "execute", name: "write_file", status: "completed" }), false);
});
