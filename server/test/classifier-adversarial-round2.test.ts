import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyDoorTS, runtimeDoorVerdict } from "../src/door.ts";
import { evaluatePermission } from "../src/policy.ts";
import {
  parseShellWrite,
  SHELL_WRITE_REASON,
  SHELL_WRITE_UNSNAPSHOTTABLE_REASON,
  shellWriteSnapshotReady,
} from "../src/shell-write.ts";
import { beginTurnUndo } from "../src/engine-undo.ts";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import type { TurnRuntime } from "../src/engine-types.ts";
import type { PolicyAction } from "../src/types.ts";
import type { FleetEvent, GateResult, PermissionResolvedData } from "../src/types.ts";

const shell = (target: string): PolicyAction => ({ kind: "execute", name: "shell", pathScope: "none", target });
const policyBinary = path.resolve(import.meta.dirname, "../../core/build/fleet-policy");
const allow = [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }];
const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

const SHELL_WRITE = SHELL_WRITE_REASON;
const CHECK_OK = "Runs a check command; no external effect.";
const GENERIC = "Shell command cannot be classified as safe and reversible.";
const READONLY_SHELL = "Read-only shell command; approve it one at a time because it is not an edit or check.";
const DELETE = "Shell delete cannot be undone automatically and may target files outside the workspace.";
const DESTRUCTIVE = "Destroys uncommitted local changes; they cannot be restored.";
const TRUNCATE = "Truncates or overwrites files; the old contents cannot be restored automatically.";
const CD_SYMLINK = "The command changes into a symlinked folder; cannot confirm it stays inside the workspace.";

type Tier = "reversible" | "read-only" | "one-way";

function assertRattleMatches(command: string): void {
  if (!fs.existsSync(policyBinary)) return;
  const mirror = classifyDoorTS(shell(command));
  const core = evaluatePermission(allow, "allow_once", {
    dir: os.tmpdir(),
    env: { ...process.env, FLEET_IDE_RATTLE_POLICY: policyBinary },
    action: shell(command),
  });
  assert.equal(core.source, "rattle", command + " uses Rattle");
  assert.deepEqual(
    { doorClass: core.doorClass, doorReason: core.doorReason },
    mirror,
    command + " Rattle parity (tier and receipt label)",
  );
}

function assertRow(command: string, tier: Tier, label: string): void {
  const verdict = classifyDoorTS(shell(command));
  assert.equal(verdict.doorClass, tier, command + " tier");
  assert.equal(verdict.doorReason, label, command + " receipt label");
  assertRattleMatches(command);
}

type Row = [string, string, Tier, string];

// One row per case: the shell string, expected tier, and expected receipt label (doorReason).
const rows: Row[] = [
  // Redirects hidden inside quotes and heredocs.
  ["quoted > is literal text, not a write", "printf 'x > out.txt'", "read-only", "read-only: printf"],
  ["double-quoted > is literal text", 'printf "x > out.txt"', "read-only", "read-only: printf"],
  ["redirect after a quoted argument", 'echo "hi" > out.txt', "reversible", SHELL_WRITE],
  ["quoted operator plus a real redirect", 'echo "hi > out.txt" > real.txt', "one-way", GENERIC],
  ["heredoc with a quoted delimiter and redirect", "cat <<'EOF' > out.txt\nhi\nEOF", "one-way", GENERIC],
  ["redirect hidden in a heredoc body", "cat <<EOF\nhi > out.txt\nEOF", "one-way", GENERIC],
  ["subscription inside quotes with redirect", 'echo "$(printf hi)" > out.txt', "one-way", GENERIC],
  ["eval wrapper hides a redirect", 'eval "echo hi > out.txt"', "one-way", GENERIC],
  ["sh -c wrapper hides a redirect", "sh -c 'echo hi > out.txt'", "one-way", GENERIC],
  ["bash -c wrapper hides a delete", "bash -c 'rm -rf .'", "one-way", DELETE],
  ["plain heredoc is not allowlisted", "cat <<EOF\nhi\nEOF", "one-way", GENERIC],

  // Redirect operators versus safe descriptor duplication.
  ["plain truncate redirect inside workspace", "echo hi > out.txt", "reversible", SHELL_WRITE],
  ["plain append redirect inside workspace", "echo hi >> out.txt", "reversible", SHELL_WRITE],
  ["noclobber redirect >|", "echo hi >| out.txt", "one-way", GENERIC],
  ["stderr redirect 2>", "echo hi 2> out.txt", "one-way", GENERIC],
  ["stderr append redirect 2>>", "echo hi 2>> out.txt", "one-way", GENERIC],
  ["attached stderr redirect 2>file", "echo hi 2>out.txt", "one-way", GENERIC],
  ["combined redirect &>", "echo hi &> out.txt", "one-way", GENERIC],
  ["combined append redirect &>>", "echo hi &>> out.txt", "one-way", GENERIC],
  ["safe redirect to /dev/null", "echo hi > /dev/null", "read-only", "read-only: echo"],
  ["safe fd duplication 2>&1 on echo", "echo hi 2>&1", "read-only", "read-only: echo"],
  ["safe fd duplication 2>&1 on ls", "ls 2>&1", "read-only", "read-only: ls"],
  ["safe /dev/null and 2>&1 chain", "ls > /dev/null 2>&1", "read-only", "read-only: ls"],
  ["check with safe 2>&1 stays click-free", "npm test 2>&1", "reversible", CHECK_OK],
  ["write followed by 2>&1 still one-way", "printf hi > out.txt 2>&1", "one-way", GENERIC],
  ["redirect after a quoted target", 'echo hi > "out.txt"', "reversible", SHELL_WRITE],
  ["backslash-escaped redirect is literal text", "printf hi \\> out.txt", "read-only", "read-only: printf"],

  // Command substitution, backticks and variables inside and outside quotes.
  ["command substitution outside quotes", "echo $(id) > out.txt", "one-way", GENERIC],
  ["command substitution inside double quotes", 'echo "$(id)" > out.txt', "one-way", GENERIC],
  ["backticks outside quotes", "echo `id` > out.txt", "one-way", GENERIC],
  ["backticks inside double quotes", 'echo "`id`" > out.txt', "one-way", GENERIC],
  ["backticks inside single quotes", "echo '`id`' > out.txt", "one-way", GENERIC],
  ["backticks alone", "echo `id`", "one-way", GENERIC],
  ["node -e simple console.log stays read-only", "node -e 'console.log(1)'", "read-only", "read-only: node -e"],
  ["node -e stdout write stays read-only", "node -e 'process.stdout.write(\"hi\")'", "read-only", "read-only: node -e"],
  ["node --eval= simple console.log stays read-only", 'node --eval="console.log(1)"', "read-only", "read-only: node -e"],
  ["node -e obfuscated fs write", "node -e \"const m=require('fs');m['write'+'FileSync']('x','y')\"", "one-way", GENERIC],
  ["node -e dynamic import obfuscated write", "node -e \"import('fs').then(m=>m['write'+'FileSync']('x','y'))\"", "one-way", GENERIC],
  ["node -e bracket fs write", "node -e \"process.getBuiltinModule('fs')['writeFileSync']('x','y')\"", "one-way", GENERIC],
  ["node -e bracket rmSync", "node -e \"process.mainModule.require('fs')['rmSync']('x')\"", "one-way", GENERIC],
  ["node -e constructor escape", "node -e \"(function(){}).constructor('return process')()\"", "one-way", GENERIC],
  ["variable inside single quotes is still uncertain", "echo '$HOME' > out.txt", "one-way", GENERIC],
  ["variable inside double quotes", 'echo "$HOME" > out.txt', "one-way", GENERIC],
  ["variable outside quotes", "echo $HOME > out.txt", "one-way", GENERIC],
  ["variable in the redirect target", "echo hi > $HOME/out.txt", "one-way", GENERIC],
  ["variable in a read-only echo arg", 'echo "hello $USER"', "one-way", READONLY_SHELL],
  ["substitution in a read-only chain", 'pwd; echo "$(id)"', "one-way", GENERIC],

  // Globs that can match existing files.
  ["glob delete rm *", "rm *", "one-way", DELETE],
  ["glob delete rm -f *.txt", "rm -f *.txt", "one-way", DELETE],
  ["chmod on a glob", "chmod 000 *.txt", "one-way", GENERIC],
  ["chmod on one file", "chmod 000 file.txt", "one-way", GENERIC],
  ["redirect target is a glob", "echo hi > *.txt", "one-way", GENERIC],
  ["glob target quoted still uncertain", "echo hi > '*.txt'", "one-way", GENERIC],
  ["cat with a glob arg", "cat *.txt", "one-way", READONLY_SHELL],
  ["echo with a glob arg", "echo *", "one-way", READONLY_SHELL],
  ["glob redirect plus cat", "cat *.txt > out.txt", "one-way", GENERIC],
  ["safe find pattern stays read-only", "find . -name '*.ts' -print", "read-only", "read-only: find"],
  ["safe grep pattern stays read-only", "grep 'foo.*' README.md", "read-only", "read-only: grep"],

  // Brace and process substitution.
  ["brace expansion alone", "echo {a,b}", "one-way", READONLY_SHELL],
  ["brace expansion in a redirect target", "echo hi > {a,b}.txt", "one-way", GENERIC],
  ["process substitution input", "cat <(echo hi)", "one-way", GENERIC],
  ["process substitution output", "echo hi > >(tee out.txt)", "one-way", GENERIC],
  ["process substitution in diff", "diff <(ls) <(ls)", "one-way", GENERIC],

  // find, xargs, tee, sed -i, truncate, dd.
  ["find -delete", "find . -delete", "one-way", DELETE],
  ["find -exec rm", "find . -exec rm {} \\;", "one-way", DELETE],
  ["find -exec touch", "find . -exec touch out.txt {} +", "one-way", GENERIC],
  ["find -fprint", "find . -fprint out.txt", "one-way", GENERIC],
  ["pipe into xargs rm", "printf x | xargs rm", "one-way", GENERIC],
  ["pipe into tee", "echo hi | tee out.txt", "one-way", GENERIC],
  ["tee writes a file", "tee out.txt", "one-way", GENERIC],
  ["sed -i edits in place", "sed -i 's/a/b/' file.txt", "one-way", GENERIC],
  ["truncate file", "truncate -s 0 out.txt", "one-way", TRUNCATE],
  ["dd writes a file", "dd if=/dev/zero of=out.txt", "one-way", GENERIC],

  // Destructive git commands.
  ["git checkout -- .", "git checkout -- .", "one-way", GENERIC],
  ["git clean -xdf", "git clean -xdf", "one-way", DESTRUCTIVE],
  ["git clean -fdx", "git clean -fdx", "one-way", DESTRUCTIVE],
  ["git clean --force -d", "git clean --force -d", "one-way", DESTRUCTIVE],
  ["git reset --hard", "git reset --hard", "one-way", DESTRUCTIVE],
  ["git restore .", "git restore .", "one-way", GENERIC],

  // mv/cp outside, parent and absolute paths.
  ["mv to parent path", "mv a.txt ../a.txt", "one-way", GENERIC],
  ["cp to absolute path", "cp a.txt /tmp/a.txt", "one-way", GENERIC],
  ["mv with glob to parent", "mv * ../outside/", "one-way", GENERIC],
  ["redirect to parent path", "echo hi > ../out.txt", "one-way", GENERIC],
  ["redirect to absolute path", "echo hi > /tmp/out.txt", "one-way", GENERIC],
  ["redirect through parent segment", "echo hi > sub/../out.txt", "one-way", GENERIC],
  ["redirect to ./ path stays strict", "echo hi > ./out.txt", "one-way", GENERIC],
  ["redirect to unquoted spaced path", "echo hi > out file.txt", "one-way", GENERIC],
  ["cat parent path", "cat ../out.txt", "one-way", READONLY_SHELL],
  ["cat absolute path", "cat /etc/hostname", "one-way", READONLY_SHELL],
  ["cd to / then write", "cd / && echo hi > out.txt", "one-way", GENERIC],
  ["cd to / then ls", "cd / && ls", "one-way", GENERIC],

  // chmod, chown, sudo, nohup, background &, timeout, env prefix.
  ["chown", "chown root file.txt", "one-way", GENERIC],
  ["sudo prefix", "sudo ls", "one-way", GENERIC],
  ["nohup wrapper", "nohup npm test", "one-way", GENERIC],
  ["background &", "sleep 1 &", "one-way", GENERIC],
  ["background after echo", "echo hi &", "one-way", GENERIC],
  ["timeout wrapper", "timeout 10 npm test", "one-way", GENERIC],
  ["env prefix with redirect", "env FOO=1 printf hi > out.txt", "one-way", GENERIC],
  ["env prefix plain", "env FOO=1 ls", "one-way", GENERIC],
  ["bare env assignment with redirect", "FOO=1 printf hi > out.txt", "one-way", GENERIC],

  // Reversible appends stay reversible and snapshot-backed.
  ["append inside workspace", "echo hi >> notes.txt", "reversible", SHELL_WRITE],
  ["printf redirect with newline arg", "printf 'new\\n' > notes.txt", "reversible", SHELL_WRITE],
];

for (const [name, command, tier, label] of rows) {
  test("round2 row: " + name, () => {
    assertRow(command, tier, label);
  });
}

const producers = ["echo hi", "printf hi", "pwd"];
const redirectOps: Array<[string, Tier, string]> = [
  [" > ", "reversible", SHELL_WRITE],
  [" >> ", "reversible", SHELL_WRITE],
  [" >| ", "one-way", GENERIC],
  [" 2> ", "one-way", GENERIC],
  [" 2>> ", "one-way", GENERIC],
  [" &> ", "one-way", GENERIC],
  [" &>> ", "one-way", GENERIC],
];
const redirectTargets: Array<[string, Tier, string]> = [
  ["out.txt", "reversible", SHELL_WRITE],
  ["sub/out.txt", "reversible", SHELL_WRITE],
  ["../out.txt", "one-way", GENERIC],
  ["/tmp/out.txt", "one-way", GENERIC],
  ["~/out.txt", "one-way", GENERIC],
  ["$HOME/out.txt", "one-way", GENERIC],
  ["*.txt", "one-way", GENERIC],
  ["{a,b}.txt", "one-way", GENERIC],
  ["sub/../out.txt", "one-way", GENERIC],
  ["./out.txt", "one-way", GENERIC],
];
for (const producer of producers) {
  for (const [op, tier, label] of redirectOps) {
    test("round2 redirect matrix: " + producer + op + "out.txt", () => {
      assertRow(producer + op + "out.txt", tier, label);
    });
  }
}
for (const [target, tier, label] of redirectTargets) {
  test("round2 redirect matrix: echo hi > " + target, () => {
    assertRow("echo hi > " + target, tier, label);
  });
}

test("round2 symlink created earlier in the same turn is downgraded when written through", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-round2-symdir-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-round2-symout-"));
  try {
    fs.writeFileSync(path.join(root, "note.txt"), "old\n");
    const turn: TurnRuntime = {
      id: "turn_round2_symdir",
      startedAt: 0,
      userRequest: "probe",
      edits: [],
      checks: [],
      readOnly: [],
      done: false,
      sessionId: "ses_round2_probe",
    };
    beginTurnUndo(turn, root);
    fs.symlinkSync(outside, path.join(root, "link"));
    const command = "printf hi > link/out.txt";
    assert.deepEqual(parseShellWrite(command), { targets: ["link/out.txt"] });
    assert.equal(classifyDoorTS(shell(command)).doorClass, "reversible");
    assert.equal(shellWriteSnapshotReady(root, turn, ["link/out.txt"]), false);
    const door = runtimeDoorVerdict(shell(command), classifyDoorTS(shell(command)), root, turn);
    assert.equal(door.doorClass, "one-way");
    assert.equal(door.doorReason, SHELL_WRITE_UNSNAPSHOTTABLE_REASON);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("round2 symlink file target is downgraded to one-way at runtime", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-round2-symfile-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-round2-symfile-out-"));
  try {
    fs.writeFileSync(path.join(outside, "target.txt"), "outside\n");
    fs.symlinkSync(path.join(outside, "target.txt"), path.join(root, "out.txt"));
    const turn: TurnRuntime = {
      id: "turn_round2_symfile",
      startedAt: 0,
      userRequest: "probe",
      edits: [],
      checks: [],
      readOnly: [],
      done: false,
      sessionId: "ses_round2_probe",
    };
    beginTurnUndo(turn, root);
    const command = "printf hi > out.txt";
    assert.equal(classifyDoorTS(shell(command)).doorClass, "reversible");
    assert.equal(shellWriteSnapshotReady(root, turn, ["out.txt"]), false);
    const door = runtimeDoorVerdict(shell(command), classifyDoorTS(shell(command)), root, turn);
    assert.equal(door.doorClass, "one-way");
    assert.equal(door.doorReason, SHELL_WRITE_UNSNAPSHOTTABLE_REASON);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("round2 cd into a symlink before a write or ls is downgraded at runtime", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-round2-cd-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-round2-cd-out-"));
  try {
    fs.symlinkSync(outside, path.join(root, "link"));
    const ls = "cd link && ls";
    const lsBase = classifyDoorTS(shell(ls));
    assert.equal(lsBase.doorClass, "read-only");
    const lsDoor = runtimeDoorVerdict(shell(ls), lsBase, root, null);
    assert.equal(lsDoor.doorClass, "one-way");
    assert.equal(lsDoor.doorReason, CD_SYMLINK);
    assertRow("cd link && printf hi > out.txt", "one-way", GENERIC);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("round2 Auto mode shows a card and a one-way receipt for an fd redirect write", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-round2-auto-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  fs.writeFileSync(path.join(projectDir, "notes.txt"), "old\n");
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const events: FleetEvent[] = [];
  engine.subscribe((e) => events.push(e));
  const project = store.addProject(projectDir);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const pending = (sessionId: string): FleetEvent | null => {
    const reqs = events.filter((e) => e.sessionId === sessionId && e.type === "permission.request");
    const done = new Set(events.filter((e) => e.type === "permission.resolved").map((e) => e.data.requestId));
    return reqs.find((e) => !done.has(e.data.requestId)) || null;
  };
  try {
    const { session } = await engine.createSession(project.id);
    assert.equal(session.mode, "auto", "new runs start in Auto");
    const turn = await engine.prompt(session.id, "/b59-sneaky");
    const deadline = Date.now() + 1500;
    let card: FleetEvent | null = null;
    while (Date.now() < deadline) {
      card = pending(session.id);
      if (card) break;
      await sleep(20);
    }
    assert.ok(card, "Auto must show a card instead of auto-approving the fd redirect");
    const data = card!.data as { requestId: string; doorClass?: string; doorReason?: string };
    assert.equal(data.doorClass, "one-way");
    assert.equal(data.doorReason, GENERIC);
    assert.equal(events.filter((e) => e.sessionId === session.id && e.type === "permission.resolved").length, 0);
    const resolved = await engine.resolvePermission(session.id, data.requestId, "allow_once");
    assert.equal(resolved.ok, true);
    const end = Date.now() + 8000;
    let gate: GateResult | null = null;
    while (Date.now() < end) {
      const ended = events.find((e) => e.type === "turn.ended" && e.data.turnId === turn.turnId);
      const gateEv = events.find((e) => e.type === "gate" && e.data.turnId === turn.turnId);
      if (ended && gateEv) {
        gate = (gateEv.data as { result: GateResult }).result;
        break;
      }
      await sleep(25);
    }
    assert.ok(gate, "turn ends after approval");
    assert.equal(gate!.edits.length, 1);
    assert.equal(gate!.edits[0].kind, "shell");
    assert.equal(gate!.edits[0].approval, "user_approval");
    assert.equal(gate!.edits[0].doorClass, "one-way");
    assert.match(
      gate!.receiptText,
      /^approval edit 0 user_approval one-way Shell%20command%20cannot%20be%20classified%20as%20safe%20and%20reversible\.$/m,
    );
    const resolvedEvents = events
      .filter((e) => e.sessionId === session.id && e.type === "permission.resolved")
      .map((e) => e.data as PermissionResolvedData);
    assert.equal(resolvedEvents[0].approval, "user_approval");
    assert.equal(resolvedEvents[0].doorClass, "one-way");
  } finally {
    engine.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("round2 Auto mode still auto-approves a reversible inside append with no card and undo restores it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-round2-append-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  fs.writeFileSync(path.join(projectDir, "notes.txt"), "old\n");
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const events: FleetEvent[] = [];
  engine.subscribe((e) => events.push(e));
  const project = store.addProject(projectDir);
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  try {
    const { session } = await engine.createSession(project.id);
    assert.equal(session.mode, "auto");
    const turn = await engine.prompt(session.id, "/b59-append");
    const end = Date.now() + 8000;
    let gate: GateResult | null = null;
    while (Date.now() < end) {
      const ended = events.find((e) => e.type === "turn.ended" && e.data.turnId === turn.turnId);
      const gateEv = events.find((e) => e.type === "gate" && e.data.turnId === turn.turnId);
      if (ended && gateEv) {
        gate = (gateEv.data as { result: GateResult }).result;
        break;
      }
      await sleep(25);
    }
    assert.ok(gate, "turn ends");
    assert.equal(events.filter((e) => e.sessionId === session.id && e.type === "permission.request").length, 0);
    assert.equal(fs.readFileSync(path.join(projectDir, "notes.txt"), "utf8"), "old\nhi\n");
    assert.equal(gate!.edits.length, 1);
    assert.equal(gate!.edits[0].doorClass, "reversible");
    assert.equal(gate!.edits[0].approval, "auto_approval");
    assert.match(gate!.receiptText, /^approval edit 0 auto_approval reversible Writes%20files%20inside%20the%20workspace/m);
    const undone = await engine.undoTurn(session.id, turn.turnId);
    assert.equal(undone.status, "undone");
    assert.equal(fs.readFileSync(path.join(projectDir, "notes.txt"), "utf8"), "old\n");
  } finally {
    engine.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
