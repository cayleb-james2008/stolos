import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import type { FleetEvent, GateResult, PermissionResolvedData, TurnUndoRec } from "../src/types.ts";
import type { TurnRuntime } from "../src/engine-types.ts";
import { beginTurnUndo, finalizeTurnUndo, undoTurn } from "../src/engine-undo.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type PermData = { requestId: string; doorClass?: string; doorReason?: string };

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-modes-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const events: FleetEvent[] = [];
  engine.subscribe((e) => events.push(e));
  const project = store.addProject(projectDir);
  return {
    dir,
    projectDir,
    store,
    engine,
    events,
    project,
    close() {
      engine.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
type T = Awaited<ReturnType<typeof setup>>;

function pending(t: T, sessionId: string): FleetEvent | null {
  const reqs = t.events.filter((e) => e.sessionId === sessionId && e.type === "permission.request");
  const done = new Set(t.events.filter((e) => e.type === "permission.resolved").map((e) => e.data.requestId));
  return reqs.find((e) => !done.has(e.data.requestId)) || null;
}

async function nextPending(t: T, sessionId: string, timeout = 8000): Promise<FleetEvent> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = pending(t, sessionId);
    if (found) return found;
    await sleep(20);
  }
  throw new Error("timed out waiting for a pending permission request");
}

async function waitTurn(t: T, turnId: string, timeout = 12000): Promise<GateResult> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const ended = t.events.find((e) => e.type === "turn.ended" && e.data.turnId === turnId);
    const gate = t.events.find((e) => e.type === "gate" && e.data.turnId === turnId);
    if (ended && gate) return (gate.data as { result: GateResult }).result;
    await sleep(25);
  }
  throw new Error("timed out waiting for turn " + turnId);
}

function freshProject(t: T, name: string): string {
  const dir = path.join(t.dir, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "note.txt"), "old\n");
  fs.writeFileSync(path.join(dir, "delete-me.txt"), "bye\n");
  return t.store.addProject(dir).id;
}

function resolvedFor(t: T, sessionId: string): PermissionResolvedData[] {
  return t.events
    .filter((e) => e.sessionId === sessionId && e.type === "permission.resolved")
    .map((e) => e.data as PermissionResolvedData);
}

function tierOf(gate: GateResult) {
  return {
    edits: gate.edits.map((e) => e.doorClass || null),
    checks: gate.checks.map((c) => c.doorClass || null),
    verdict: gate.verdict,
  };
}

test("Ask, Auto and Full access run the same turn with the same tiers and verdict; only the asking changes", async () => {
  const t = await setup();
  try {
    const results: Record<string, { gate: GateResult; requests: number }> = {};
    for (const mode of ["ask", "auto", "full-access"]) {
      const projectId = freshProject(t, "mode-" + mode);
      const projectDir = t.store.getProject(projectId)!.path;
      const { session } = await t.engine.createSession(projectId);
      assert.equal(session.mode, "auto", "new runs start in Auto");
      if (mode !== "auto") await t.engine.setConfig(session.id, "mode", mode);
      const before = t.events.length;
      const turn = await t.engine.prompt(session.id, "/b55-modes");
      if (mode === "ask") {
        const edit = (await nextPending(t, session.id)).data as PermData;
        assert.equal(edit.doorClass, "reversible");
        assert.equal((await t.engine.resolvePermission(session.id, edit.requestId, "allow_once", { grantReversible: true })).ok, true);
        const del = (await nextPending(t, session.id)).data as PermData;
        assert.equal(del.doorClass, "one-way");
        await t.engine.resolvePermission(session.id, del.requestId, "allow_once");
      } else if (mode === "auto") {
        const del = (await nextPending(t, session.id)).data as PermData;
        assert.equal(del.doorClass, "one-way");
        assert.equal(del.doorReason, "Shell delete cannot be undone automatically and may target files outside the workspace.");
        await t.engine.resolvePermission(session.id, del.requestId, "allow_once");
      }
      const gate = await waitTurn(t, turn.turnId);
      const requests = t.events.slice(before).filter((e) => e.sessionId === session.id && e.type === "permission.request").length;
      if (mode === "auto") assert.equal(requests, 1, "Auto asks only for the one-way delete");
      if (mode === "ask") assert.equal(requests, 2, "Ask asks for the reversible grant and the one-way delete");
      if (mode === "full-access") assert.equal(requests, 0, "Full access shows no cards");
      const resolved = resolvedFor(t, session.id);
      if (mode === "full-access") {
        assert.equal(resolved.length, 4);
        assert.ok(resolved.every((r) => r.approval === "auto_approval"));
        assert.ok(resolved.some((r) => r.doorClass === "one-way" && r.approval === "auto_approval"));
      }
      assert.equal(gate.edits.length, 3);
      assert.equal(gate.checks.length, 1);
      assert.deepEqual(gate.edits.map((e) => e.approval), mode === "auto" ? ["auto_approval", "auto_approval", "user_approval"] : mode === "full-access" ? ["auto_approval", "auto_approval", "auto_approval"] : ["batch_approval", "batch_approval", "user_approval"]);
      const approvalLines = gate.receiptText.split("\n").filter((l) => /^approval (edit|check) /.test(l));
      assert.equal(approvalLines.length, 4, "every edit and check has an approval line with a tier");
      assert.ok(approvalLines.some((l) => / one-way /.test(l)), "the one-way delete tier is recorded");
      assert.equal(gate.edits[2].doorClass, "one-way");
      assert.equal(gate.checks[0].doorClass, "reversible");
      assert.equal(fs.existsSync(path.join(projectDir, "delete-me.txt")), false);

      const undone = await t.engine.undoTurn(session.id, turn.turnId);
      assert.equal(undone.status, "undone", mode + " undo restores snapshotable one-way steps");
      assert.equal(fs.readFileSync(path.join(projectDir, "note.txt"), "utf8"), "old\n");
      assert.equal(fs.existsSync(path.join(projectDir, "shell.txt")), false);
      assert.equal(fs.readFileSync(path.join(projectDir, "delete-me.txt"), "utf8"), "bye\n");
      results[mode] = { gate, requests };
    }
    assert.deepEqual(tierOf(results.ask.gate), tierOf(results.auto.gate));
    assert.deepEqual(tierOf(results.ask.gate), tierOf(results["full-access"].gate));
  } finally {
    await t.close();
  }
});

test("Full access runs an unsnapshottable one-way step without a card and records that it is not undoable", async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.dir, "outside.txt"), "outside\n");
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.setConfig(session.id, "mode", "full-access");
    const turn = await t.engine.prompt(session.id, "/b49-outside-write");
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(t.events.filter((e) => e.sessionId === session.id && e.type === "permission.request").length, 0);
    assert.equal(resolvedFor(t, session.id)[0].approval, "auto_approval");
    assert.equal(resolvedFor(t, session.id)[0].doorClass, "one-way");
    assert.ok(gate.undo?.notRestorable.some((x) => x.path === "../outside.txt"), "unsnapshottable step is named");
    assert.match(gate.receiptText, /^approval edit 0 auto_approval one-way /m);
    const undone = await t.engine.undoTurn(session.id, turn.turnId);
    assert.equal(undone.status, "partial");
    assert.ok(undone.notRestored.some((x) => x.path === "../outside.txt"));
    const gateAfter = t.events.filter((e) => e.type === "gate" && e.data.turnId === turn.turnId).at(-1)!;
    const receipt = (gateAfter.data.result as GateResult).receiptText;
    assert.match(receipt, /^undo status partial$/m);
    assert.match(receipt, /^undo not_restored ..%2Foutside.txt /m);
  } finally {
    await t.close();
  }
});

test("Full access keeps a failed check NOT VERIFIED and Auto still asks before an unsnapshottable outside write", async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.dir, "outside.txt"), "outside\n");
    const full = await t.engine.createSession(t.project.id);
    await t.engine.setConfig(full.session.id, "mode", "full-access");
    const failedTurn = await t.engine.prompt(full.session.id, "/check-only-fail");
    const failedGate = await waitTurn(t, failedTurn.turnId);
    assert.equal(failedGate.verdict, "CHECK_FAILED");
    assert.notEqual(failedGate.verdict, "VERIFIED");
    assert.equal(t.events.filter((e) => e.sessionId === full.session.id && e.type === "permission.request").length, 0);

    const autoProject = freshProject(t, "auto-outside");
    const auto = await t.engine.createSession(autoProject);
    const turn = await t.engine.prompt(auto.session.id, "/b49-outside-write");
    const req = (await nextPending(t, auto.session.id)).data as PermData;
    assert.equal(req.doorClass, "one-way");
    await t.engine.resolvePermission(auto.session.id, req.requestId, "allow_once");
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(gate.edits[0].approval, "user_approval");
    const undone = await t.engine.undoTurn(auto.session.id, turn.turnId);
    assert.equal(undone.status, "partial");
  } finally {
    await t.close();
  }
});

test("manual Run check keeps read-only steps and adds a tier and reason for the new check", async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.projectDir, "package.json"), JSON.stringify({ name: "manual-check", private: true, scripts: { test: "node -e \"\"" } }));
    const { session } = await t.engine.createSession(t.project.id);
    const turn = await t.engine.prompt(session.id, "/read-only-grant");
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(gate.readOnly?.length, 5, "the turn gate carries the read-only steps");
    const res = await t.engine.runCheck(session.id, turn.turnId);
    assert.equal(res.ok, true, "manual check ran");
    if (!res.ok) return;
    assert.equal(res.gate.readOnly?.length, 5, "the manual-check gate keeps the read-only steps");
    const last = res.gate.checks[res.gate.checks.length - 1];
    assert.equal(last.approval, "user_approval");
    assert.equal(last.doorClass, "reversible");
    assert.equal(last.doorReason, "Runs a check command; no external effect.");
    assert.match(res.gate.receiptText, new RegExp("^approval check " + (res.gate.checks.length - 1) + " user_approval reversible ", "m"));
    assert.match(res.gate.receiptText, /^approval read_only 0 auto_approval read-only /m);
  } finally {
    await t.close();
  }
});

test("one-way shell steps inside the workspace are undoable from the snapshot and non-snapshot commands stay not undoable", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-undo-shell-"));
  const store = new Store(path.join(dir, "data"));
  store.load();
  const project = store.addProject(dir);
  const sessionId = "ses_probe";
  store.addSession({ id: sessionId, projectId: project.id, fxSessionId: null, title: "probe", createdAt: 1, updatedAt: 1, status: "idle", turns: 0 });
  try {
    const mkTurn = (id: string): TurnRuntime => ({ id, startedAt: 0, userRequest: "probe", edits: [], checks: [], readOnly: [], done: false, sessionId });
    const run = async (id: string, command: string, mutate: () => void, doorClass: string) => {
      const turn = mkTurn(id);
      beginTurnUndo(turn, dir);
      mutate();
      turn.edits.push({ path: null, at: 1, kind: "shell", exitCode: 0, outcome: "ok", command, doorClass, approval: "auto_approval" });
      const info = finalizeTurnUndo(store, turn, dir);
      assert.ok(info, id + " has undo info");
      const rec = store.getTurnUndo(sessionId, id) as TurnUndoRec;
      const result = await undoTurn({
        store,
        emit: () => ({ seq: 1, at: 1, type: "noop", data: {} }) as FleetEvent,
        eventsFor: () => [],
        isRuntimeBusy: () => false,
        tick: () => 1,
      }, sessionId, id);
      return { info, rec, result };
    };

    fs.writeFileSync(path.join(dir, "keep.txt"), "old\n");
    const touch = await run("turn_touch", "touch new.txt", () => fs.writeFileSync(path.join(dir, "new.txt"), ""), "one-way");
    assert.equal(touch.rec.notRestorable.length, 0, "touch inside workspace is covered by the snapshot");
    assert.equal(touch.result.status, "undone");
    assert.equal(fs.existsSync(path.join(dir, "new.txt")), false);

    const tee = await run("turn_tee", "printf x | tee teed.txt", () => fs.writeFileSync(path.join(dir, "teed.txt"), "x"), "one-way");
    assert.equal(tee.rec.notRestorable.length, 0, "pipe to tee inside workspace is covered by the snapshot");
    assert.equal(tee.result.status, "undone");
    assert.equal(fs.existsSync(path.join(dir, "teed.txt")), false);

    fs.mkdirSync(path.join(dir, "tree", "sub"), { recursive: true });
    fs.writeFileSync(path.join(dir, "tree", "sub", "a.txt"), "a\n");
    const find = await run("turn_find", "find tree -delete", () => fs.rmSync(path.join(dir, "tree"), { recursive: true }), "one-way");
    assert.equal(find.rec.notRestorable.length, 0, "find -delete inside workspace is covered by files and folders snapshot");
    assert.equal(find.result.status, "undone");
    assert.equal(fs.readFileSync(path.join(dir, "tree", "sub", "a.txt"), "utf8"), "a\n");

    fs.mkdirSync(path.join(dir, "empty"));
    const rmdir = await run("turn_rmdir", "rmdir empty", () => fs.rmdirSync(path.join(dir, "empty")), "one-way");
    assert.equal(rmdir.rec.notRestorable.length, 0, "rmdir empty folder is covered by the snapshot");
    assert.equal(rmdir.result.status, "undone");
    assert.equal(fs.existsSync(path.join(dir, "empty")), true);

    fs.mkdirSync(path.join(dir, "empty2"));
    const rmR = await run("turn_rm_r", "rm -r empty2", () => fs.rmdirSync(path.join(dir, "empty2")), "one-way");
    assert.equal(rmR.rec.notRestorable.length, 0, "rm -r empty folder is covered by the snapshot");
    assert.equal(rmR.result.status, "undone");
    assert.equal(fs.existsSync(path.join(dir, "empty2")), true);

    const outside = await run("turn_outside", "touch ../outside.txt", () => {}, "one-way");
    assert.ok(outside.rec.notRestorable.some((x) => x.path === "../outside.txt"));

    fs.mkdirSync(path.join(dir, "node_modules"));
    const skipped = await run("turn_npm", "npm install", () => fs.writeFileSync(path.join(dir, "node_modules", "x.js"), "x"), "one-way");
    assert.ok(skipped.rec.notRestorable.some((x) => /cannot be snapshotted/.test(x.reason) || x.path === "node_modules/x.js"));

    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-undo-outside-"));
    try {
      fs.symlinkSync(outsideDir, path.join(dir, "link"));
      const symlink = await run("turn_symlink", "printf hi > link/out.txt", () => fs.writeFileSync(path.join(outsideDir, "out.txt"), "hi"), "one-way");
      assert.ok(symlink.rec.notRestorable.some((x) => /cannot be snapshotted/.test(x.reason)));
    } finally {
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("stored mode is authoritative, survives config refresh, and fx is always launched in ask mode", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-mode-store-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const argvFile = path.join(dir, "argv.log");
  const prevArgv = process.env.FAKE_FX_ARGV_FILE;
  process.env.FAKE_FX_ARGV_FILE = argvFile;
  const store = new Store(path.join(dir, "data"));
  store.load();
  const project = store.addProject(projectDir);
  let engine = new Engine({ store, fxPath: FAKE_FX });
  try {
    const { session } = await engine.createSession(project.id);
    assert.equal(store.getSession(session.id)?.mode, "auto");
    const auto = await engine.setConfig(session.id, "mode", "full-access");
    assert.equal(store.getSession(session.id)?.mode, "full-access");
    assert.equal(auto.find((o) => o.id === "mode")?.currentValue, "full-access");
    engine.dispose();

    engine = new Engine({ store, fxPath: FAKE_FX });
    const refreshed = await engine.setConfig(session.id, "model", "gpt-6-luna");
    assert.equal(store.getSession(session.id)?.mode, "full-access", "stored mode is not overwritten by fx config");
    assert.equal(refreshed.find((o) => o.id === "mode")?.currentValue, "full-access");
    const asks = fs.readFileSync(argvFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    assert.ok(asks.length >= 1);
    assert.ok(asks.every((args) => args.includes("--permission-mode") && args[args.indexOf("--permission-mode") + 1] === "ask"), "fx always runs in ask mode; Stolos enforces the run mode");
  } finally {
    engine.dispose();
    if (prevArgv === undefined) delete process.env.FAKE_FX_ARGV_FILE;
    else process.env.FAKE_FX_ARGV_FILE = prevArgv;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
