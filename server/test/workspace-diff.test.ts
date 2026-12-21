import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  captureWorkspaceSnapshot,
  checkCommandMayWrite,
  detectShellCommandWrites,
  diffWorkspaceSnapshots,
  shellStepChanges,
} from "../src/workspace-diff.ts";

function tempProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-ws-diff-"));
  fs.writeFileSync(path.join(dir, "a.txt"), "one\n");
  fs.writeFileSync(path.join(dir, "b.txt"), "two\n");
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "sub", "c.txt"), "three\n");
  return dir;
}

test("a before/after workspace snapshot lists created, changed and deleted files only", () => {
  const dir = tempProject();
  try {
    const before = captureWorkspaceSnapshot(dir);
    assert.ok(before);
    fs.writeFileSync(path.join(dir, "a.txt"), "changed\n");
    fs.rmSync(path.join(dir, "b.txt"));
    fs.writeFileSync(path.join(dir, "d.txt"), "new\n");
    fs.mkdirSync(path.join(dir, "node_modules"));
    fs.writeFileSync(path.join(dir, "node_modules", "skip.js"), "x");
    fs.mkdirSync(path.join(dir, ".git"));
    fs.writeFileSync(path.join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");
    const after = captureWorkspaceSnapshot(dir);
    assert.ok(after);
    assert.deepEqual(diffWorkspaceSnapshots(before!, after!), ["a.txt", "b.txt", "d.txt"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rewriting the same bytes or touching mtime alone is not a file change", () => {
  const dir = tempProject();
  try {
    const before = captureWorkspaceSnapshot(dir);
    assert.ok(before);
    fs.writeFileSync(path.join(dir, "a.txt"), "one\n");
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(dir, "b.txt"), later, later);
    const after = captureWorkspaceSnapshot(dir);
    assert.ok(after);
    assert.deepEqual(diffWorkspaceSnapshots(before!, after!), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("shell step mapping uses the snapshot diff first and parses the command only without one", () => {
  const dir = tempProject();
  try {
    const before = captureWorkspaceSnapshot(dir);
    fs.writeFileSync(path.join(dir, "a.txt"), "changed\n");
    fs.writeFileSync(path.join(dir, "new.txt"), "new\n");
    const after = captureWorkspaceSnapshot(dir);
    const fromSnap = shellStepChanges({ before, after, command: "echo unrelated" });
    assert.equal(fromSnap.source, "snapshot");
    assert.deepEqual(fromSnap.paths, ["a.txt", "new.txt"]);

    const noSnapshot = shellStepChanges({ before: null, after: null, command: "pwd && git status && npm test && echo x > f" });
    assert.equal(noSnapshot.source, "command");
    assert.deepEqual(noSnapshot.paths, ["f"]);

    const quiet = shellStepChanges({ before: null, after: null, command: "npm test" });
    assert.equal(quiet.source, "none");
    assert.deepEqual(quiet.paths, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("command fallback covers redirects, inline interpreters, sed -i, mv/cp, tee and find -delete", () => {
  const cases: Array<[string, boolean, string[]]> = [
    ['echo hi > "notes.txt"', true, ["notes.txt"]],
    ["echo hi >> notes.txt", true, ["notes.txt"]],
    ["echo hi >| notes.txt", true, ["notes.txt"]],
    ["echo hi 2> err.txt", true, ["err.txt"]],
    ["echo hi &> all.txt", true, ["all.txt"]],
    ["ls 2>&1", false, []],
    ["ls > /dev/null 2>&1", false, []],
    ["python3 - <<'PY'\nfrom pathlib import Path\nPath('a.txt').write_text('x')\nPY", true, []],
    ["node -e \"require('fs').writeFileSync('a.txt','x')\"", true, []],
    ["bash -c 'echo x > inner.txt'", true, ["inner.txt"]],
    ["sed -i 's/a/b/' notes.txt", true, ["notes.txt"]],
    ["sed -i.bak 's/a/b/' notes.txt", true, ["notes.txt"]],
    ["mv a.txt b.txt", true, ["a.txt", "b.txt"]],
    ["cp a.txt copy.txt", true, ["a.txt", "copy.txt"]],
    ["printf x | tee out.txt", true, ["out.txt"]],
    ["find . -delete", true, []],
    ["cd sub && echo x > f.txt", true, ["f.txt"]],
    ["env VAR=1 bash -c 'echo x > env.txt'", true, ["env.txt"]],
    ["timeout 5 echo x > timed.txt", true, ["timed.txt"]],
    ["pwd && git status && npm test", false, []],
    ["cat a.txt", false, []],
  ];
  for (const [command, writes, paths] of cases) {
    const got = detectShellCommandWrites(command);
    assert.equal(got.writes, writes, command + " writes");
    assert.deepEqual(got.paths, paths, command + " paths");
  }
});

test("checkCommandMayWrite flags write-shaped check commands and keeps real checks safe", () => {
  const writes = [
    "python3 - <<'PY'\nx\nPY\nnpm test && npm run typecheck",
    "echo hi > f && npm test",
    "sed -i s/a/b/ f && npm test",
    "find . -delete && npm test",
    "node -e 'x' && npm test",
    "bash -c 'true' && npm test",
    "npm test && tee out.txt",
  ];
  for (const cmd of writes) assert.equal(checkCommandMayWrite(cmd), true, cmd);
  const safe = [
    "npm test",
    "node --test",
    "pwd && git status && npm test",
    "npm test 2>&1",
    "pwd && git status && npm test && npm run typecheck",
    "grep -qx ready report.txt",
    "cat hello.txt",
  ];
  for (const cmd of safe) assert.equal(checkCommandMayWrite(cmd), false, cmd);
});
