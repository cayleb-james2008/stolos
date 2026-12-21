import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { setupContractEngine, runTurnWithApprovals } from "./contract-harness.ts";
import type { FleetEvent, GateResult } from "../src/types.ts";

function latestGate(events: FleetEvent[], turnId: string): GateResult {
  const gates = events.filter((e) => e.type === "gate" && e.data.turnId === turnId);
  assert.ok(gates.length > 0, "a gate event exists for " + turnId);
  return gates[gates.length - 1].data.result as GateResult;
}

test("undoing a turn restores three edited files in one action and the receipt shows undone", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const { turnId, gate } = await runTurnWithApprovals(h, session.id, "/turn-three");
    assert.deepEqual(gate.undo?.files, ["one.txt", "three.txt", "two.txt"]);
    assert.equal(fs.existsSync(path.join(h.projectDir, "one.txt")), true);
    assert.equal(fs.existsSync(path.join(h.projectDir, "two.txt")), true);
    assert.equal(fs.existsSync(path.join(h.projectDir, "three.txt")), true);

    const result = await h.engine.undoTurn(session.id, turnId);
    assert.equal(result.status, "undone");
    assert.equal(result.ok, true);
    assert.deepEqual(result.restored.sort(), ["one.txt", "three.txt", "two.txt"]);
    assert.deepEqual(result.notRestored, []);
    assert.equal(result.summary, "Undone: restored 3 files.");
    for (const rel of ["one.txt", "two.txt", "three.txt"]) {
      assert.equal(fs.existsSync(path.join(h.projectDir, rel)), false, rel + " is removed");
    }
    const updated = latestGate(h.events, turnId);
    assert.equal(updated.undo?.result?.status, "undone");
    assert.match(updated.receiptText, /^undo status undone$/m);
    assert.match(updated.receiptText, /^undo restored one\.txt$/m);
    assert.match(updated.receiptText, /^undo restored two\.txt$/m);
    assert.match(updated.receiptText, /^undo restored three\.txt$/m);
    assert.ok(h.events.some((e) => e.type === "turn.undone" && e.data.turnId === turnId));
    const stored = h.store.getTurnUndo(session.id, turnId);
    assert.equal(stored?.result?.status, "undone");
  } finally {
    h.cleanup();
  }
});

test("undoing a turn restores files written or changed by an approved shell command", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(path.join(h.projectDir, "shell.txt"), "old\n");
    const { session } = await h.engine.createSession(h.project.id);
    const first = await runTurnWithApprovals(h, session.id, "/turn-shell-write");
    assert.equal(fs.readFileSync(path.join(h.projectDir, "shell.txt"), "utf8"), "new\n");
    assert.deepEqual(first.gate.undo?.files, ["shell.txt"]);
    const modified = await h.engine.undoTurn(session.id, first.turnId);
    assert.equal(modified.status, "undone");
    assert.equal(fs.readFileSync(path.join(h.projectDir, "shell.txt"), "utf8"), "old\n");

    fs.rmSync(path.join(h.projectDir, "shell.txt"));
    const second = await runTurnWithApprovals(h, session.id, "/turn-shell-write");
    assert.equal(fs.existsSync(path.join(h.projectDir, "shell.txt")), true);
    const created = await h.engine.undoTurn(session.id, second.turnId);
    assert.equal(created.status, "undone");
    assert.equal(fs.existsSync(path.join(h.projectDir, "shell.txt")), false);

    const third = await runTurnWithApprovals(h, session.id, "/turn-shell-write");
    assert.equal(fs.existsSync(path.join(h.projectDir, "shell.txt")), true);
    const createdAgain = await h.engine.undoTurn(session.id, third.turnId);
    assert.equal(createdAgain.status, "undone");
    assert.equal(fs.existsSync(path.join(h.projectDir, "shell.txt")), false);
  } finally {
    h.cleanup();
  }
});

test("undoing a turn that deleted an outside file is partial and names the file", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const { turnId, gate } = await runTurnWithApprovals(h, session.id, "/outside-delete");
    const target = gate.undo?.notRestorable.find((item) => /outside-keep\.txt$/.test(item.path));
    assert.ok(target, "outside delete is named as not restorable");
    assert.match(target!.reason, /outside the workspace/i);
    assert.deepEqual(gate.undo?.files, []);

    const result = await h.engine.undoTurn(session.id, turnId);
    assert.equal(result.status, "partial");
    assert.equal(result.ok, false);
    assert.equal(result.restored.length, 0);
    assert.ok(result.notRestored.some((item) => /outside-keep\.txt$/.test(item.path)));
    assert.equal(result.summary, "Partially undone: restored 0 files. Not restored: 1 file.");
    assert.doesNotMatch(result.summary, /^Undone:/);
    assert.equal((JSON.stringify(result).match(/outside-keep\.txt/g) || []).length, 1, "the not-restored file is named once in the result");
    const updated = latestGate(h.events, turnId);
    assert.match(updated.receiptText, /^undo status partial$/m);
    assert.match(updated.receiptText, /^undo not_restored .*outside-keep\.txt/m);
  } finally {
    h.cleanup();
  }
});

test("a turn with no file changes has no undo control", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const { turnId, gate } = await runTurnWithApprovals(h, session.id, "/question");
    assert.equal(gate.verdict, "NO_CHANGES");
    assert.equal(gate.undo, undefined);
    await assert.rejects(h.engine.undoTurn(session.id, turnId), /nothing to undo/);
  } finally {
    h.cleanup();
  }
});

test("turn undo names a file changed outside the app as not restored", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const { turnId } = await runTurnWithApprovals(h, session.id, "/turn-three");
    fs.writeFileSync(path.join(h.projectDir, "two.txt"), "edited outside\n");
    const result = await h.engine.undoTurn(session.id, turnId);
    assert.equal(result.status, "partial");
    assert.deepEqual(result.restored.sort(), ["one.txt", "three.txt"]);
    assert.deepEqual(result.notRestored.map((n) => n.path), ["two.txt"]);
    assert.match(result.notRestored[0].reason, /outside the app/i);
    assert.equal(fs.readFileSync(path.join(h.projectDir, "two.txt"), "utf8"), "edited outside\n");
    assert.equal(fs.existsSync(path.join(h.projectDir, "one.txt")), false);
  } finally {
    h.cleanup();
  }
});

test("turn undo availability and result survive a daemon reload", async () => {
  const h = setupContractEngine();
  try {
    const dataDir = path.join(h.dir, "data");
    const { session } = await h.engine.createSession(h.project.id);
    const { turnId } = await runTurnWithApprovals(h, session.id, "/turn-three");
    h.engine.dispose();

    const store2 = new Store(dataDir);
    store2.load();
    const engine2 = new Engine({ store: store2, fxPath: path.join(import.meta.dirname, "fixtures", "fake-fx.mjs") });
    try {
      const events2: FleetEvent[] = [];
      engine2.subscribe((e) => events2.push(e));
      const prior = engine2.eventsFor(session.id).filter((e) => e.type === "gate" && e.data.turnId === turnId);
      const priorGate = prior[prior.length - 1].data.result as GateResult;
      assert.deepEqual(priorGate.undo?.files, ["one.txt", "three.txt", "two.txt"]);
      const result = await engine2.undoTurn(session.id, turnId);
      assert.equal(result.status, "undone");
      assert.ok(events2.some((e) => e.type === "turn.undone" && e.data.turnId === turnId));
    } finally {
      engine2.dispose();
    }

    const store3 = new Store(dataDir);
    store3.load();
    const engine3 = new Engine({ store: store3, fxPath: path.join(import.meta.dirname, "fixtures", "fake-fx.mjs") });
    try {
      const events3 = engine3.eventsFor(session.id);
      const gates = events3.filter((e) => e.type === "gate" && e.data.turnId === turnId);
      const afterGate = gates[gates.length - 1].data.result as GateResult;
      assert.equal(afterGate.undo?.result?.status, "undone");
      assert.match(afterGate.receiptText, /^undo status undone$/m);
      const again = await engine3.undoTurn(session.id, turnId);
      assert.equal(again.status, "undone");
      assert.equal(fs.existsSync(path.join(h.projectDir, "one.txt")), false);
    } finally {
      engine3.dispose();
    }
  } finally {
    fs.rmSync(h.dir, { recursive: true, force: true });
  }
});
