import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyDoorTS, runtimeDoorVerdict } from "../src/door.ts";
import { evaluatePermission } from "../src/policy.ts";
import { parseShellWrite, SHELL_WRITE_UNSNAPSHOTTABLE_REASON, shellWriteSnapshotReady } from "../src/shell-write.ts";
import { beginTurnUndo } from "../src/engine-undo.ts";
import type { TurnRuntime } from "../src/engine-types.ts";
import type { PolicyAction } from "../src/types.ts";

const shell = (target: string): PolicyAction => ({ kind: "execute", name: "shell", pathScope: "none", target });
const policyBinary = path.resolve(import.meta.dirname, "../../core/build/fleet-policy");
const allow = [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }];

function assertRattleMatches(command: string): void {
  if (!fs.existsSync(policyBinary)) return;
  const mirror = classifyDoorTS(shell(command));
  const core = evaluatePermission(allow, "allow_once", {
    dir: os.tmpdir(),
    env: { ...process.env, FLEET_IDE_RATTLE_POLICY: policyBinary },
    action: shell(command),
  });
  assert.equal(core.source, "rattle", command + " uses Rattle");
  assert.deepEqual({ doorClass: core.doorClass, doorReason: core.doorReason }, mirror, command + " Rattle parity");
}

function newTurn(id: string): TurnRuntime {
  return { id, startedAt: 0, userRequest: "probe", edits: [], checks: [], readOnly: [], done: false, sessionId: "ses_probe" };
}

test("adversarial shell writes are never labelled reversible", () => {
  const commands = [
    // quoting around expansion hides a command in the old parser
    "printf '$(id)' > shell.txt",
    'printf "$(id)" > shell.txt',
    "printf '`id`' > shell.txt",
    "printf \"`id`\" > shell.txt",
    "printf '*' > shell.txt",
    'printf "*" > shell.txt',
    "printf '$HOME' > shell.txt",
    'printf "$HOME" > shell.txt',
    // glob target and chained redirect
    "printf hi > *.txt",
    "printf hi > a.txt > b.txt",
    "printf hi >> a.txt >> b.txt",
    // env assignment, heredoc, tee, dd, find, xargs, git helpers
    "FOO=bar printf hi > shell.txt",
    "cat <<EOF > shell.txt\nhello\nEOF",
    "printf hi > shell.txt | tee other.txt",
    "pwd | tee out.txt",
    "dd if=/dev/zero of=out.txt",
    "find . -delete",
    "printf x | xargs rm",
    "find . -print0 | xargs -0 cat",
    "git diff --ext-diff",
    "git log --ext-diff",
    "git -c core.pager=cat log",
  ];
  for (const command of commands) {
    assert.equal(parseShellWrite(command), null, command + " parser rejects it");
    const verdict = classifyDoorTS(shell(command));
    assert.equal(verdict.doorClass, "one-way", command + " is one-way, got " + verdict.doorClass);
    assertRattleMatches(command);
  }
});

test("adversarial read-only shapes with globs, heredocs and git helpers are one-way", () => {
  for (const command of [
    "cat *.txt",
    "ls *.ts",
    "echo *",
    "printf '*'",
    "grep foo *.ts",
    "rg foo src/*.ts",
    "cat <<EOF\nhello\nEOF",
    "git diff --ext-diff",
    "git -c core.fsmonitor=false status",
  ]) {
    const verdict = classifyDoorTS(shell(command));
    assert.equal(verdict.doorClass, "one-way", command + " is one-way, got " + verdict.doorClass);
    assertRattleMatches(command);
  }
  // The safe allowlisted find pattern and grep regex pattern stay read-only.
  assert.equal(classifyDoorTS(shell("find . -name '*.ts' -print")).doorClass, "read-only");
  assert.equal(classifyDoorTS(shell("grep 'foo.*' README.md")).doorClass, "read-only");
  assertRattleMatches("find . -name '*.ts' -print");
  assertRattleMatches("grep 'foo.*' README.md");
});

test("a symlink created earlier in the turn and written through is downgraded to one-way at runtime", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-symlink-write-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-symlink-out-"));
  try {
    fs.writeFileSync(path.join(root, "note.txt"), "old\n");
    const turn = newTurn("turn_symlink");
    beginTurnUndo(turn, root);
    fs.symlinkSync(outside, path.join(root, "link"));
    const command = "printf hi > link/out.txt";
    assert.deepEqual(parseShellWrite(command), { targets: ["link/out.txt"] });
    assert.equal(shellWriteSnapshotReady(root, turn, ["link/out.txt"]), false);
    const door = runtimeDoorVerdict(shell(command), classifyDoorTS(shell(command)), root, turn);
    assert.equal(door.doorClass, "one-way");
    assert.equal(door.doorReason, SHELL_WRITE_UNSNAPSHOTTABLE_REASON);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("cd into a symlink is downgraded to one-way at runtime, while a real folder stays read-only", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-symlink-cd-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-symlink-cd-out-"));
  try {
    fs.mkdirSync(path.join(root, "real"));
    fs.symlinkSync(outside, path.join(root, "link"));
    const symlinkCommand = "cd link && ls";
    const base = classifyDoorTS(shell(symlinkCommand));
    assert.equal(base.doorClass, "read-only");
    const downgraded = runtimeDoorVerdict(shell(symlinkCommand), base, root, null);
    assert.equal(downgraded.doorClass, "one-way");
    assert.match(downgraded.doorReason, /symlink/i);
    const realCommand = "cd real && ls";
    const realBase = classifyDoorTS(shell(realCommand));
    assert.equal(realBase.doorClass, "read-only");
    assert.equal(runtimeDoorVerdict(shell(realCommand), realBase, root, null).doorClass, "read-only");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});
