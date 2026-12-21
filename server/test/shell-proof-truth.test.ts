import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { classifyTS, evaluateReceipt, formatReceipt, parseReceipt, resolveCorePath, coreInfo } from "../src/gate.ts";
import { checkCommandMayWrite } from "../src/workspace-diff.ts";
import { setupContractEngine, runTurnWithApprovals } from "./contract-harness.ts";
import { createAskSession } from "./ask.ts";
import type { ReceiptCheck } from "../src/types.ts";

const HEREDOC = "python3 - <<'PY'\nfrom pathlib import Path\nPath(\"shared/types.ts\").write_text(\"x\")\nPY\nnpm test && npm run typecheck";

function check(at: number, passed: boolean, command: string, exitCode: number | null = passed ? 0 : 1): ReceiptCheck {
  return { command, passed, exitCode, at };
}

function writePackageJson(projectDir: string): void {
  fs.writeFileSync(
    path.join(projectDir, "package.json"),
    JSON.stringify({ name: "probe", version: "1.0.0", scripts: { test: "node --test", typecheck: "node --test" } }),
  );
}

test("an approved one-way heredoc script editing several files lists every file as a one-way edit", async () => {
  const h = setupContractEngine();
  try {
    writePackageJson(h.projectDir);
    const { session } = await createAskSession(h.engine, h.project.id);
    const { turnId, gate, turnEvents } = await runTurnWithApprovals(h, session.id, "/b60-heredoc");
    const expected = ["docs/api.md", "server/routes.ts", "shared/types.ts", "web/client.ts"];
    assert.deepEqual(gate.edits.map((e) => e.path).sort(), expected);
    for (const edit of gate.edits) {
      assert.equal(edit.kind, "shell");
      assert.equal(edit.exitCode, 0);
      assert.equal(edit.outcome, "ok");
      assert.equal(edit.approval, "user_approval");
      assert.equal(edit.doorClass, "one-way");
      assert.match(edit.doorReason || "", /Shell command cannot be classified as safe and reversible\./);
    }
    assert.equal(turnEvents.filter((e) => e.type === "permission.request").length, 1, "one approval card");
    const parsed = parseReceipt(gate.receiptText);
    assert.equal(parsed.edits.length, expected.length);
    for (const p of expected) {
      assert.match(gate.receiptText, new RegExp("^edit \\d+ " + p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + " shell 0 ok ", "m"));
    }
    const approvals = gate.receiptText.split("\n").filter((l) => /^approval edit \d+ user_approval one-way /.test(l));
    assert.equal(approvals.length, expected.length, "each changed file names its one-way approval");
    assert.equal(gate.verdict, "NEEDS_CHECK");
    assert.notEqual(gate.verdict, "CHECK_PASSED");
    assert.notEqual(gate.verdict, "VERIFIED");

    assert.ok(gate.undo?.files, "undo covers snapshot-visible shell changes");
    assert.deepEqual([...gate.undo!.files].sort(), expected);
    for (const p of expected) assert.equal(fs.existsSync(path.join(h.projectDir, p)), true);
    const undone = await h.engine.undoTurn(session.id, turnId);
    for (const p of expected) assert.equal(fs.existsSync(path.join(h.projectDir, p)), false, p + " restored");
    for (const p of expected) assert.ok(undone.restored.includes(p), p + " in undo result");
  } finally {
    h.cleanup();
  }
});

test("a check that ran before a later shell write cannot verify the turn", async () => {
  const h = setupContractEngine();
  try {
    writePackageJson(h.projectDir);
    const { session } = await createAskSession(h.engine, h.project.id);
    const { gate } = await runTurnWithApprovals(h, session.id, "/b60-check-then-write");
    assert.deepEqual(gate.edits.map((e) => e.path), ["shared/types.ts"]);
    assert.equal(gate.edits[0].kind, "shell");
    assert.equal(gate.edits[0].doorClass, "one-way");
    const preEditCheck = gate.checks.find((c) => c.command === "npm test");
    assert.ok(preEditCheck && preEditCheck.passed, "the earlier check passed");
    assert.ok(preEditCheck!.at < gate.edits[0].at, "the check ran before the shell edit");
    assert.notEqual(gate.verdict, "VERIFIED");
    assert.notEqual(gate.verdict, "CHECK_PASSED");
    assert.equal(gate.verdict, "NEEDS_CHECK");
    assert.match(gate.receiptText, /^edit \d+ shared\/types\.ts shell 0 ok /m);
  } finally {
    h.cleanup();
  }
});

test("a gate receipt with one edit and a pre-edit check never returns VERIFIED", () => {
  const text = formatReceipt("turn_pre", 1, 200, "end_turn", [{ at: 100, path: "a.txt", kind: "shell", exitCode: 0, outcome: "ok", command: "echo x > a.txt" }], [
    check(90, true, "npm test"),
  ]);
  const verdict = classifyTS(text);
  assert.equal(verdict.verdict, "NEEDS_CHECK");
  const res = evaluateReceipt(text, { dir: path.join(path.dirname(resolveCorePath()), "tmp"), env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
  if (coreInfo().exists) assert.equal(res.source, "rattle");
  assert.equal(res.verdict, "NEEDS_CHECK");
});

test("a check-only receipt whose check command can write is not CHECK_PASSED in the mirror or the core", () => {
  const text = formatReceipt("turn_guard", 1, 200, "end_turn", [], [check(110, true, HEREDOC)]);
  const mirror = classifyTS(text);
  assert.equal(mirror.verdict, "NEEDS_CHECK");
  assert.equal(mirror.summary, "The check command can change files; run a check again.");
  const res = evaluateReceipt(text, { dir: path.join(path.dirname(resolveCorePath()), "tmp"), env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
  if (coreInfo().exists) assert.equal(res.source, "rattle");
  assert.equal(res.verdict, "NEEDS_CHECK");
  assert.equal(res.summary, "The check command can change files; run a check again.");
});

test("check-only receipts keep CHECK_PASSED for write-free check commands", () => {
  const safeText = formatReceipt("turn_safe", 1, 200, "end_turn", [], [check(110, true, "pwd && git status && npm test")]);
  assert.equal(classifyTS(safeText).verdict, "CHECK_PASSED");
  const writeText = formatReceipt("turn_write", 1, 200, "end_turn", [], [check(110, true, "sed -i s/a/b/ f && npm test")]);
  assert.equal(classifyTS(writeText).verdict, "NEEDS_CHECK");
  const res = evaluateReceipt(writeText, { dir: path.join(path.dirname(resolveCorePath()), "tmp"), env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
  if (coreInfo().exists) assert.equal(res.source, "rattle");
  assert.equal(res.verdict, "NEEDS_CHECK");
});

test("a reversible in-workspace append in Auto keeps no card and shows its changed file as an edit", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(path.join(h.projectDir, "notes.txt"), "old\n");
    const { session } = await h.engine.createSession(h.project.id);
    assert.equal(session.mode, "auto");
    const { gate, turnEvents } = await runTurnWithApprovals(h, session.id, "/b59-append");
    assert.equal(turnEvents.filter((e) => e.type === "permission.request").length, 0, "no approval card");
    assert.equal(fs.readFileSync(path.join(h.projectDir, "notes.txt"), "utf8"), "old\nhi\n");
    assert.equal(gate.edits.length, 1);
    assert.equal(gate.edits[0].path, "notes.txt");
    assert.equal(gate.edits[0].kind, "shell");
    assert.equal(gate.edits[0].doorClass, "reversible");
    assert.equal(gate.edits[0].approval, "auto_approval");
    assert.equal(parseReceipt(gate.receiptText).edits[0].command, "echo hi >> notes.txt");
    assert.match(gate.receiptText, /^approval edit 0 auto_approval reversible Writes%20files%20inside%20the%20workspace/m);
  } finally {
    h.cleanup();
  }
});

test("a rejected or cancelled permission drops its pending shell snapshot", async () => {
  type StepTurn = { stepSnapshots?: Map<string, unknown> };
  const waitFor = async (pred: () => boolean, label: string) => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      if (pred()) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("timed out: " + label);
  };
  const h = setupContractEngine();
  try {
    const runtimes = (h.engine as unknown as { runtimes: Map<string, { turn: StepTurn | null }> }).runtimes;
    const ask = await createAskSession(h.engine, h.project.id);
    await h.engine.prompt(ask.session.id, "/b49-shell-write");
    await waitFor(() => h.events.some((e) => e.type === "permission.request"), "reject permission request");
    const rejectedTurn = runtimes.get(ask.session.id)!.turn!;
    const rejectedReq = h.events.find((e) => e.type === "permission.request")!.data as { requestId: string; tool: { toolCallId?: string } };
    const rejectedId = rejectedReq.tool.toolCallId || "";
    assert.ok(rejectedTurn.stepSnapshots?.has(rejectedId), "pending snapshot exists before the reject");
    await h.engine.resolvePermission(ask.session.id, rejectedReq.requestId, "reject_once");
    assert.equal(rejectedTurn.stepSnapshots?.size ?? 0, 0, "rejected permission drops its snapshot");
    assert.equal(rejectedTurn.stepSnapshots, undefined, "empty map is cleared");

    const ask2 = await createAskSession(h.engine, h.project.id);
    const mark = h.events.length;
    await h.engine.prompt(ask2.session.id, "/b49-shell-write");
    await waitFor(() => h.events.slice(mark).some((e) => e.type === "permission.request"), "cancel permission request");
    const cancelledTurn = runtimes.get(ask2.session.id)!.turn!;
    const cancelledReq = h.events.slice(mark).find((e) => e.type === "permission.request")!.data as { tool: { toolCallId?: string } };
    const cancelledId = cancelledReq.tool.toolCallId || "";
    assert.ok(cancelledTurn.stepSnapshots?.has(cancelledId), "pending snapshot exists before the cancel");
    h.engine.cancel(ask2.session.id);
    assert.equal(cancelledTurn.stepSnapshots?.size ?? 0, 0, "cancelled permission drops its snapshot");
  } finally {
    h.cleanup();
  }
});

test("write-shaped checks stay unproven after receipt encoding, in the mirror and the core", () => {
  assert.equal(checkCommandMayWrite("npm test%0Arm -rf x"), true, "encoded newline");
  const writeShaped = [
    "npm test\nrm -rf x",
    "sed 's/a/b/' -i f && npm test",
    "sed -n -i 's/a/b/' f && npm test",
    "npm run build && npm test",
    "make && npm test",
    "git checkout -- f && npm test",
  ];
  for (const command of writeShaped) assert.equal(checkCommandMayWrite(command), true, command);
  const dir = fs.mkdtempSync(path.join(path.dirname(resolveCorePath()), "tmp-"));
  try {
    for (const [i, command] of writeShaped.entries()) {
      const text = formatReceipt("turn_guard_" + i, 1, 200, "end_turn", [], [check(110, true, command)]);
      const mirror = classifyTS(text);
      assert.equal(mirror.verdict, "NEEDS_CHECK", "mirror: " + JSON.stringify(command));
      const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
      if (coreInfo().exists) assert.equal(res.source, "rattle", "core source: " + JSON.stringify(command));
      assert.equal(res.verdict, "NEEDS_CHECK", "core: " + JSON.stringify(command));
      assert.equal(res.summary, mirror.summary, "summary parity: " + JSON.stringify(command));
    }
    for (const command of ["npm test", "npm run typecheck", "pwd && git status && npm test", "node --test", "grep -q x f && npm test"]) {
      assert.equal(checkCommandMayWrite(command), false, command);
      const text = formatReceipt("turn_safe_" + command.length + "_" + command.charCodeAt(0), 1, 200, "end_turn", [], [check(110, true, command)]);
      assert.equal(classifyTS(text).verdict, "CHECK_PASSED", command);
      const res = evaluateReceipt(text, { dir, env: { ...process.env, FLEET_IDE_RATTLE_CORE: resolveCorePath() } });
      if (coreInfo().exists) assert.equal(res.source, "rattle");
      assert.equal(res.verdict, "CHECK_PASSED", "core: " + command);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
