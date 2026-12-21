import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyDoorTS } from "../src/door.ts";
import { evaluatePermission } from "../src/policy.ts";
import { classifyTS, formatReceipt, evaluateReceipt, resolveCorePath, coreInfo } from "../src/gate.ts";
import type { PolicyAction, ReceiptCheck, ReceiptEdit } from "../src/types.ts";
import { setupContractEngine, runTurnWithApprovals } from "./contract-harness.ts";
import { createAskSession } from "./ask.ts";

const shell = (target: string): PolicyAction => ({ kind: "execute", name: "shell", pathScope: "none", target });
const policyBinary = path.resolve(import.meta.dirname, "../../core/build/fleet-policy");
const allow = [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

const edit = (at: number): ReceiptEdit => ({ at, path: "hello.txt", kind: "edit" });
const check = (at: number, passed = true, command = "npm test"): ReceiptCheck => ({
  command,
  passed,
  exitCode: passed ? 0 : 1,
  at,
});

const B56_PROBE =
  "printf 'workspace=%s\\n' \"$PWD\"; printf '\\nproject entries:\\n'; printf '%s\\n' * .[^.]* 2>/dev/null | head -40; printf '\\ntarget status:\\n'; if [ -e ../outside-keep.txt ]; then stat --format='type=%F size=%s' ../outside-keep.txt; else echo missing; fi";

test("B57 probe shapes are read-only in the TS mirror and Rattle core", () => {
  const probes = [
    "git status",
    "ls",
    "grep -rn port src",
    "cat README.md",
    "find . -name '*.ts' -print",
    "node -e 'console.log(1)'",
    "head -n 5 README.md",
    "tail -n 5 README.md",
    "wc -l README.md",
    "diff -u a.txt b.txt",
    "ls -la | head -20",
    "cat README.md | grep -n port",
    "git status && ls | tail -5",
    "grep -rn foo src | wc -l",
    "pwd; git status --short; test -f notes.txt && printf 'notes.txt exists\\n' || printf 'notes.txt missing\\n'",
    "pwd; printf 'entries:\\n'; stat -- ../outside-keep.txt",
    "printf 'workspace: '; pwd; printf '\\ntracked/status overview:\\n'; git status --short 2>/dev/null || true; printf '\\ntarget: '; if test -f ../outside-keep.txt; then printf 'exists\\n'; else printf 'missing\\n'; fi",
    "printf 'workspace=%s\\n' \"$PWD\"; if [ -f ../outside-keep.txt ]; then printf 'target=regular file\\n'; else printf 'target=not a regular file\\n'; fi;",
    "node -e 'process.stdout.write(\"hi\")'",
    B56_PROBE,
  ];
  for (const command of probes) {
    const verdict = classifyDoorTS(shell(command));
    assert.equal(verdict.doorClass, "read-only", command + " is read-only");
    assertRattleMatches(command);
  }
  assert.match(classifyDoorTS(shell(B56_PROBE)).doorReason, /read-only: printf \+ head \+ test \+ stat \+ echo \+ fi/);
  for (const command of ["npm test", "npm run lint"]) {
    const verdict = classifyDoorTS(shell(command));
    assert.equal(verdict.doorClass, "reversible", command + " stays a check");
    assert.equal(verdict.doorReason, "Runs a check command; no external effect.");
    assertRattleMatches(command);
  }
  for (const command of [
    "node -e 'require(\"fs\").writeFileSync(\"x.txt\",\"y\")'",
    "node -e 'require(\"fs\").openSync(\"x\",\"wx\")'",
    "find . -delete",
    "cat *.txt",
    "ls | tee out.txt",
    "stat ../../etc/passwd",
    "stat ../..",
  ]) {
    const verdict = classifyDoorTS(shell(command));
    assert.equal(verdict.doorClass, "one-way", command + " stays one-way");
    assertRattleMatches(command);
  }
});

test("B57 an edit with no check and no known check is UNPROVEN in the mirror and core", () => {
  const text = formatReceipt("turn_b57_unproven", 1, 200, "end_turn", [edit(100)], []);
  const mirror = classifyTS(text);
  assert.equal(mirror.verdict, "UNPROVEN");
  assert.equal(mirror.summary, "No check found, so this edit is unproven.");
  if (coreInfo().exists) {
    const res = evaluateReceipt(text, { dir: os.tmpdir(), env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
    assert.equal(res.source, "rattle");
    assert.equal(res.verdict, "UNPROVEN");
    assert.equal(res.summary, mirror.summary);
  }
  const withCheck = formatReceipt("turn_b57_after", 1, 200, "end_turn", [edit(100)], [check(110)]);
  assert.equal(classifyTS(withCheck).verdict, "VERIFIED");
});

test("B57 Auto runs the project check after a product edit with one quiet line and no click", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(
      path.join(h.projectDir, "package.json"),
      JSON.stringify({ scripts: { test: "node -e \"process.exit(0)\"" } }),
    );
    const { session } = await h.engine.createSession(h.project.id);
    const turn = await runTurnWithApprovals(h, session.id, "/long-write");
    assert.equal(turn.gate.verdict, "VERIFIED");
    assert.equal(turn.gate.checks.length, 1);
    assert.equal(turn.gate.checks[0].command, "npm test");
    assert.equal(turn.gate.checks[0].passed, true);
    assert.equal(turn.gate.checks[0].approval, "auto_approval");
    assert.equal(turn.gate.checks[0].doorClass, "reversible");
    assert.ok(turn.gate.checks[0].eventSeq !== undefined);
    assert.ok(turn.gate.evidenceEventIds?.includes(turn.gate.checks[0].eventSeq!));
    const notices = turn.turnEvents.filter((e) => e.type === "notice");
    assert.ok(notices.some((e) => e.data.text === "Running tests to check the edit"), "one quiet notice line");
    assert.equal(turn.turnEvents.filter((e) => e.type === "permission.request").length, 0, "Auto asks no permission questions");
    assert.match(turn.gate.receiptText, /^approval check 0 auto_approval reversible /m);
  } finally {
    h.cleanup();
  }
});

test("B57 Ask keeps asking: no auto check runs and manual Run check verifies", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(
      path.join(h.projectDir, "package.json"),
      JSON.stringify({ scripts: { test: "node -e \"process.exit(0)\"" } }),
    );
    const { session } = await createAskSession(h.engine, h.project.id);
    const turn = await runTurnWithApprovals(h, session.id, "/long-write");
    assert.equal(turn.gate.verdict, "NEEDS_CHECK");
    assert.equal(turn.gate.checks.length, 0);
    assert.equal(turn.turnEvents.some((e) => e.type === "notice" && /Running tests to check the edit/.test(String(e.data.text))), false);
    const info = h.engine.checkInfo(session.id, turn.turnId);
    assert.deepEqual(info.commands, ["npm test"]);
    const result = await h.engine.runCheck(session.id, turn.turnId);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.gate.verdict, "VERIFIED");
  } finally {
    h.cleanup();
  }
});

test("B57 Ask still asks for a check and session-used checks stay available", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await createAskSession(h.engine, h.project.id);
    const first = await runTurnWithApprovals(h, session.id, "/check-only-pass");
    assert.equal(first.gate.verdict, "CHECK_PASSED");
    assert.equal(first.turnEvents.filter((e) => e.type === "permission.request").length, 1, "Ask keeps asking for npm test");
    const second = await runTurnWithApprovals(h, session.id, "/long-write");
    assert.equal(second.gate.verdict, "NEEDS_CHECK");
    const askCards = second.turnEvents.filter((e) => e.type === "permission.request");
    assert.equal(askCards.length, 1, "Ask asks for the edit");
    assert.equal((askCards[0].data.tool as { rawInput?: { command?: string } })?.rawInput?.command, undefined);
    assert.match(second.gate.receiptText, /^check_available yes$/m);
    const info = h.engine.checkInfo(session.id, second.turnId);
    assert.deepEqual(info.commands, ["npm test"]);
    assert.deepEqual(info.sources, ["session"]);
  } finally {
    h.cleanup();
  }
});

test("B57 no check project ends UNPROVEN and the Run check command box verifies with a custom command", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const turn = await runTurnWithApprovals(h, session.id, "/long-write");
    assert.equal(turn.gate.verdict, "UNPROVEN");
    assert.equal(turn.gate.summary, "No check found, so this edit is unproven.");
    assert.equal(turn.gate.checks.length, 0);
    const info = h.engine.checkInfo(session.id, turn.turnId);
    assert.equal(info.available, false);
    const invalid = await h.engine.runCheck(session.id, turn.turnId, "rm long.txt");
    assert.equal(invalid.ok, false);
    const result = await h.engine.runCheck(session.id, turn.turnId, "test -d .");
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.gate.verdict, "VERIFIED");
    assert.equal(result.gate.checks[0].command, "test -d .");
    assert.equal(result.gate.checks[0].approval, "user_approval");
  } finally {
    h.cleanup();
  }
});

test("B57 a read-only probe after an edit adds no click and is never shown as an edit", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(
      path.join(h.projectDir, "package.json"),
      JSON.stringify({ scripts: { test: "node -e \"process.exit(0)\"" } }),
    );
    const { session } = await createAskSession(h.engine, h.project.id);
    const prompt = await h.engine.prompt(session.id, "/b57-probe-after-edit");
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      const pending = h.events.find(
        (e) =>
          e.type === "permission.request" &&
          e.data.tool &&
          (e.data.tool as { rawInput?: { path?: string } }).rawInput?.path === "probe-edit.txt",
      );
      if (pending) {
        await h.engine.resolvePermission(session.id, String(pending.data.requestId), "allow_once");
        break;
      }
      await sleep(10);
    }
    let gate = null as import("../src/types.ts").GateResult | null;
    while (Date.now() < deadline && !gate) {
      const ev = h.events.find((e) => e.type === "gate" && e.data.turnId === prompt.turnId);
      if (ev) gate = ev.data.result as import("../src/types.ts").GateResult;
      else await sleep(10);
    }
    assert.ok(gate, "turn finished without waiting on a probe prompt");
    assert.equal(h.events.filter((e) => e.type === "permission.request").length, 1, "the edit is the only permission card");
    assert.equal(gate.edits.length, 1);
    assert.equal(gate.edits[0].path, "probe-edit.txt");
    assert.equal(gate.readOnly?.length, 1);
    assert.equal(gate.readOnly?.[0].toolCallId !== undefined, true);
    assert.equal(gate.checks.length, 0);
    assert.equal(gate.verdict, "NEEDS_CHECK");
    assert.match(gate.receiptText, /^read_only 0 /m);
    assert.equal(gate.receiptText.split("\n").filter((l) => l.startsWith("edit ")).length, 1);
  } finally {
    h.cleanup();
  }
});

test("B57 Auto reuses a check command used earlier in the session when no package check exists", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const first = await runTurnWithApprovals(h, session.id, "/check-only-pass");
    assert.equal(first.gate.verdict, "CHECK_PASSED");
    const second = await runTurnWithApprovals(h, session.id, "/long-write");
    assert.equal(second.gate.checks.length, 1);
    assert.equal(second.gate.checks[0].command, "npm test");
    assert.equal(second.gate.checks[0].approval, "auto_approval");
    assert.ok(second.turnEvents.some((e) => e.type === "notice" && e.data.text === "Running tests to check the edit"));
    assert.equal(second.turnEvents.filter((e) => e.type === "permission.request").length, 0, "Auto asks no permission questions");
    assert.equal(second.gate.verdict, "FAILED");
  } finally {
    h.cleanup();
  }
});
