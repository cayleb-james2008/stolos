import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { coreInfo } from "../src/gate.ts";
import type { FleetEvent, GateResult, ToolState } from "../src/types.ts";
import { createAskSession } from "./ask.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");
const BAD_FX = path.join(import.meta.dirname, "fixtures", "fake-fx-bad-init.mjs");

type PermissionData = { requestId: string; options: Array<{ kind: string }>; tool: ToolState | null };
type GateData = { result: GateResult };
const eventTitle = (e: FleetEvent): string | undefined => (e.data.session as { title?: string } | undefined)?.title;

function setup(opts: { idleMs?: number; cancelGraceMs?: number; steerTimeoutMs?: number } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX, ...opts });
  const events: FleetEvent[] = [];
  const waiting: Array<{ pred: (e: FleetEvent) => boolean; resolve: (e: FleetEvent) => void; timer: NodeJS.Timeout }> = [];
  engine.subscribe((e) => {
    events.push(e);
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (waiting[i].pred(e)) {
        clearTimeout(waiting[i].timer);
        waiting[i].resolve(e);
        waiting.splice(i, 1);
      }
    }
  });
  const project = store.addProject(projectDir);
  const next = (pred: (e: FleetEvent) => boolean, label: string, timeout = 8000) =>
    new Promise<FleetEvent>((resolve, reject) => {
      const existing = events.find(pred);
      if (existing) {
        resolve(existing);
        return;
      }
      const timer = setTimeout(() => reject(new Error("timed out waiting for " + label)), timeout);
      waiting.push({ pred, resolve, timer });
    });
  return { dir, projectDir, store, engine, events, next, project };
}

test("a run with two approvals ends verified with a receipt", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    assert.ok(session.fxSessionId);
    const turn = await t.engine.prompt(session.id, "write hello and check it");
    assert.ok(turn.turnId);

    const p1 = await t.next((e) => e.type === "permission.request", "first permission");
    const p1d = p1.data as PermissionData;
    assert.equal(p1d.options[0].kind, "allow_once");
    assert.equal((p1d.tool?.rawInput as { path?: string } | undefined)?.path, "hello.txt");
    await t.engine.resolvePermission(session.id, p1d.requestId, "allow_once");

    const p2 = await t.next((e) => e.type === "permission.request" && e.data.requestId !== p1d.requestId, "second permission");
    const p2d = p2.data as PermissionData;
    assert.equal(p2d.options[0].kind, "allow_once");
    await t.engine.resolvePermission(session.id, p2d.requestId, "allow_once");

    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(gate.data.turnId, turn.turnId);
    assert.equal(g.verdict, "VERIFIED");
    assert.equal(g.source, coreInfo().exists ? "rattle" : "ts");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "hello.txt");
    assert.equal(g.checks.length, 1);
    assert.equal(g.checks[0].passed, true);
    assert.equal(g.checks[0].command, "node --test");
    assert.match(g.receiptText, /fleet-gate-receipt v1/);

    const logged = t.store.readEvents(session.id);
    assert.ok(logged.some((e) => e.type === "permission.request"));
    assert.ok(logged.some((e) => e.type === "permission.resolved"));
    assert.ok(logged.some((e) => e.type === "gate"));
    const userMsg = logged.find((e) => e.type === "user.message");
    assert.equal(userMsg?.data.text, "write hello and check it");
    assert.ok(logged.findIndex((e) => e.type === "user.message") < logged.findIndex((e) => e.type === "turn.started"));
    assert.ok(t.events.some((e) => e.type === "session.updated" && eventTitle(e) === "write hello and check it"));
    assert.ok(logged.every((e, i) => i === 0 || e.seq > logged[i - 1].seq));
    const rec = t.store.getSession(session.id);
    assert.equal(rec?.status, "idle");
    assert.equal(rec?.title, "Fake verified run");

    const cfg = await t.engine.setConfig(session.id, "model", "gpt-5.6-luna");
    assert.equal(cfg.find((o) => o.id === "model")?.currentValue, "gpt-5.6-luna");
  } finally {
    t.engine.dispose();
  }
});

test("rejecting the first approval cancels the turn and leaves nothing verified", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "write hello");
    const p1 = await t.next((e) => e.type === "permission.request", "permission");
    await t.engine.resolvePermission(session.id, (p1.data as PermissionData).requestId, "reject_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NO_CHANGES");
    assert.equal(g.edits.length, 0);
    const ended = t.events.find((e) => e.type === "turn.ended");
    assert.equal(ended?.data.stopReason, "cancelled");
  } finally {
    t.engine.dispose();
  }
});

test("a client fs write asks for approval, records an edit, and gates on the later check", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-write");
    const pWrite = await t.next((e) => e.type === "permission.request", "fs write permission");
    const w = pWrite.data as PermissionData;
    assert.equal(w.tool?.kind, "edit");
    assert.equal((w.tool?.rawInput as { path?: string } | undefined)?.path, "via-fs.txt");
    assert.equal(fs.existsSync(path.join(t.projectDir, "via-fs.txt")), false);
    await t.engine.resolvePermission(session.id, w.requestId, "allow_once");
    const pShell = await t.next((e) => e.type === "permission.request" && e.data.requestId !== w.requestId, "shell permission");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "via-fs.txt"), "utf8"), "from fs\n");
    await t.engine.resolvePermission(session.id, (pShell.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "VERIFIED");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "via-fs.txt");
    const writeCards = new Set(
      t.events
        .filter((e) => e.type === "tool.call" || e.type === "tool.update")
        .map((e) => e.data.tool as ToolState | undefined)
        .filter((tool): tool is ToolState => Boolean(tool && tool.name === "write_file"))
        .map((tool) => tool.toolCallId),
    );
    assert.equal(writeCards.size, 1, "an fx-announced fs write keeps one tool card");
  } finally {
    t.engine.dispose();
  }
});

test("rejecting a client fs write leaves the file absent", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-write");
    const pWrite = await t.next((e) => e.type === "permission.request", "fs write permission");
    await t.engine.resolvePermission(session.id, (pWrite.data as PermissionData).requestId, "reject_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(fs.existsSync(path.join(t.projectDir, "via-fs.txt")), false);
  } finally {
    t.engine.dispose();
  }
});

test("auto and full-access modes let client fs writes through without a synthetic card", async () => {
  for (const mode of ["auto", "full-access"]) {
    const t = setup();
    try {
      const { session } = await createAskSession(t.engine, t.project.id);
      await t.engine.setConfig(session.id, "mode", mode);
      assert.equal(t.store.getSession(session.id)?.mode, mode);
      await t.engine.prompt(session.id, "/fs-write");
      const gate = await t.next((e) => e.type === "gate", mode + " gate");
      assert.equal((gate.data as GateData).result.verdict, "VERIFIED");
      assert.equal(fs.readFileSync(path.join(t.projectDir, "via-fs.txt"), "utf8"), "from fs\n");
      assert.equal(t.events.filter((e) => e.type === "permission.request").length, 0, mode + " shows no cards for reversible steps");
      const resolved = t.events.filter((e) => e.type === "permission.resolved");
      assert.equal(resolved.length, 2, mode + " records the auto-approved edit and check");
      assert.ok(resolved.every((e) => e.data.approval === "auto_approval" && e.data.doorClass === "reversible"));
    } finally {
      t.engine.dispose();
    }
  }
});

test("a path swapped to an outside symlink while its write card is pending is rejected", async () => {
  const t = setup();
  const outside = path.join(t.dir, "outside");
  fs.mkdirSync(outside);
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-write");
    const p = await t.next((e) => e.type === "permission.request", "fs write permission");
    fs.symlinkSync(path.join(outside, "escaped.txt"), path.join(t.projectDir, "via-fs.txt"));
    await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(fs.existsSync(path.join(outside, "escaped.txt")), false);
  } finally {
    t.engine.dispose();
  }
});

test("an unknown permission option cannot approve a client fs write", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-write");
    const p = await t.next((e) => e.type === "permission.request", "fs write permission");
    await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "totally-bogus-option");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal(fs.existsSync(path.join(t.projectDir, "via-fs.txt")), false);
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    const resolved = t.events.find((e) => e.type === "permission.resolved");
    assert.equal(resolved?.data.cancelled, true);
  } finally {
    t.engine.dispose();
  }
});

test("allow-for-session on a tool write still records one edit", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-approved");
    const p = await t.next((e) => e.type === "permission.request", "write permission");
    await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "allow_always");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NEEDS_CHECK");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "auto-fs.txt");
  } finally {
    t.engine.dispose();
  }
});

test("a write approved through the tool permission lets the client fs write through without a second card", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-approved");
    const pWrite = await t.next((e) => e.type === "permission.request", "write permission");
    await t.engine.resolvePermission(session.id, (pWrite.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "auto-fs.txt"), "utf8"), "via approved\n");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NEEDS_CHECK");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "auto-fs.txt");
    assert.equal(t.events.filter((e) => e.type === "permission.request").length, 1);
  } finally {
    t.engine.dispose();
  }
});

test("a fresh engine recovers an interrupted turn, clears pending permissions, and keeps seq monotonic", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const dataDir = path.join(dir, "data");
  const store = new Store(dataDir);
  store.load();
  const project = store.addProject(projectDir);
  store.addSession({ id: "ses_crash", projectId: project.id, fxSessionId: "fake_fx_session_1", title: "Crashed", createdAt: 1, updatedAt: 2, status: "running", turns: 1 });
  store.appendEvent({ seq: 5, at: 10, sessionId: "ses_crash", type: "turn.started", data: { turnId: "turn_1", at: 10 } });
  store.appendEvent({ seq: 9, at: 11, sessionId: "ses_crash", type: "permission.request", data: { requestId: "perm_1", options: [] } });
  store.saveNow();

  const reloaded = new Store(dataDir);
  reloaded.load();
  const engine = new Engine({ store: reloaded, fxPath: FAKE_FX });
  try {
    const evs = reloaded.readEvents("ses_crash");
    assert.ok(evs.some((e) => e.type === "permission.resolved" && e.data.requestId === "perm_1"));
    const ended = evs.find((e) => e.type === "turn.ended");
    assert.equal(ended?.data.stopReason, "connection_lost");
    const rec = reloaded.getSession("ses_crash");
    assert.equal(rec?.status, "idle");
    assert.equal(rec?.lastStopReason, "connection_lost");
    assert.ok(evs.every((e, i) => i === 0 || e.seq > evs[i - 1].seq));
    const nextEv = engine.emit("ses_crash", "notice", { text: "after restart" });
    assert.ok(nextEv.seq > 9);
  } finally {
    engine.dispose();
  }
});

test("concurrent prompts wait for the ACP handshake and start one ordered turn", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const project = store.addProject(projectDir);
  store.addSession({ id: "ses_race", projectId: project.id, fxSessionId: "fake_fx_session_1", title: "Race", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  const prevDelay = process.env.FAKE_FX_INIT_DELAY;
  process.env.FAKE_FX_INIT_DELAY = "120";
  const engine = new Engine({ store, fxPath: FAKE_FX });
  try {
    const settled = await Promise.allSettled([engine.prompt("ses_race", "first"), engine.prompt("ses_race", "second")]);
    assert.equal(settled.filter((r) => r.status === "fulfilled").length, 1);
    const bad = settled.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    assert.equal(bad.length, 1);
    assert.match(String(bad[0].reason?.message || bad[0].reason), /already running/i);
    const evs = store.readEvents("ses_race");
    assert.equal(evs.filter((e) => e.type === "turn.started").length, 1);
    const prompts = evs.filter((e) => e.type === "user.message");
    assert.equal(prompts.length, 1);
    assert.equal(prompts[0].data.text, "first");
    assert.equal(evs.filter((e) => e.type === "turn.ended").length, 0);
  } finally {
    engine.dispose();
    if (prevDelay === undefined) delete process.env.FAKE_FX_INIT_DELAY;
    else process.env.FAKE_FX_INIT_DELAY = prevDelay;
  }
});

test("an initialize failure closes the spawned engine and leaves no runtime", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const pidfile = path.join(dir, "pids.txt");
  const prevPid = process.env.FAKE_FX_PIDFILE;
  process.env.FAKE_FX_PIDFILE = pidfile;
  const engine = new Engine({ store, fxPath: BAD_FX });
  try {
    const project = store.addProject(projectDir);
    await assert.rejects(engine.createSession(project.id), /boom/);
    assert.equal(store.listSessions().length, 0);
    store.addSession({ id: "ses_pre", projectId: project.id, fxSessionId: "old_fx", title: "Existing", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
    await assert.rejects(engine.prompt("ses_pre", "hello"), /boom/);
    await assert.rejects(engine.prompt("ses_pre", "hello again"), /boom/);
    assert.equal(store.readEvents("ses_pre").filter((e) => e.type === "turn.started").length, 0);
    const pids = fs.readFileSync(pidfile, "utf8").trim().split("\n").map(Number).filter(Boolean);
    assert.ok(pids.length >= 3);
    let alive = pids.length;
    for (let i = 0; i < 40; i++) {
      alive = pids.filter((pid) => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      }).length;
      if (!alive) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(alive, 0);
  } finally {
    if (prevPid === undefined) delete process.env.FAKE_FX_PIDFILE;
    else process.env.FAKE_FX_PIDFILE = prevPid;
    engine.dispose();
  }
});

test("restart recovery closes a turn older than 4000 streamed events and survives a torn tail", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const dataDir = path.join(dir, "data");
  const store = new Store(dataDir);
  store.load();
  const project = store.addProject(projectDir);
  store.addSession({ id: "ses_long", projectId: project.id, fxSessionId: "fake_fx_session_1", title: "Long", createdAt: 1, updatedAt: 2, status: "running", turns: 1 });
  const lines = [JSON.stringify({ seq: 1, at: 1, sessionId: "ses_long", type: "turn.started", data: { turnId: "turn_long", at: 1 } })];
  for (let i = 0; i < 4005; i++) {
    lines.push(JSON.stringify({ seq: i + 2, at: i + 2, sessionId: "ses_long", type: "message.delta", data: { role: "agent", messageId: "m", text: "" } }));
  }
  store.saveNow();
  const file = store.sessionLogPath("ses_long");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join("\n") + "\n" + '{"seq":999999,"type":"message.delta"');

  const reloaded = new Store(dataDir);
  reloaded.load();
  const engine = new Engine({ store: reloaded, fxPath: FAKE_FX });
  try {
    const evs = reloaded.readEvents("ses_long");
    assert.ok(evs.some((e) => e.type === "turn.ended" && e.data.stopReason === "connection_lost"));
    assert.equal(reloaded.getSession("ses_long")?.lastStopReason, "connection_lost");
    assert.ok(evs.every((e, i) => i === 0 || e.seq > evs[i - 1].seq));
  } finally {
    engine.dispose();
  }
});

test("closing a runtime during a turn ends the turn cleanly and allows a new prompt", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "write hello");
    await t.next((e) => e.type === "permission.request", "permission");
    await t.engine.closeRuntime(session.id);
    const ended = await t.next((e) => e.type === "turn.ended", "turn end");
    assert.ok(["cancelled", "connection_lost"].includes(String(ended.data.stopReason)));
    const brokenGate = await t.next((e) => e.type === "gate" && e.data.turnId === ended.data.turnId, "broken gate");
    assert.equal((brokenGate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(t.store.getSession(session.id)?.status, "idle");
    const again = await t.engine.prompt(session.id, "write hello again");
    assert.ok(again.turnId);
    assert.equal(t.store.readEvents(session.id).filter((e) => e.type === "turn.started").length, 2);
  } finally {
    t.engine.dispose();
  }
});

test("broadcast reaches subscribers without writing to a session log", () => {
  const t = setup();
  try {
    const ev = t.engine.broadcast("session.removed", { id: "ses_gone" }, "ses_gone");
    assert.ok(ev.seq > 0);
    assert.ok(t.events.some((e) => e.type === "session.removed" && e.seq === ev.seq));
    assert.equal(t.store.readEvents("ses_gone").length, 0);
  } finally {
    t.engine.dispose();
  }
});

test("renaming a run while a turn is running is not overwritten by the engine title update", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "write hello");
    const p1 = await t.next((e) => e.type === "permission.request", "first permission");
    const firstId = (p1.data as PermissionData).requestId;
    await t.engine.rename(session.id, "My explicit name");
    await t.engine.resolvePermission(session.id, firstId, "allow_once");
    const p2 = await t.next((e) => e.type === "permission.request" && e.data.requestId !== firstId, "second permission");
    await t.engine.resolvePermission(session.id, (p2.data as PermissionData).requestId, "allow_once");
    await t.next((e) => e.type === "gate", "gate");
    assert.equal(t.store.getSession(session.id)?.title, "My explicit name");
    assert.equal(t.store.getSession(session.id)?.titleLocked, true);
  } finally {
    t.engine.dispose();
  }
});

test("renaming a session updates the title without starting a turn", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const res = await t.engine.rename(session.id, "A clearer name");
    assert.equal(res.title, "A clearer name");
    assert.equal(t.store.getSession(session.id)?.title, "A clearer name");
    assert.equal(t.store.readEvents(session.id).filter((e) => e.type === "turn.started").length, 0);
    assert.equal(t.events.filter((e) => e.type === "permission.request").length, 0);
  } finally {
    t.engine.dispose();
  }
});

test("a workspace folder removed from disk fails with a clear message", async () => {
  const t = setup();
  fs.rmSync(t.projectDir, { recursive: true, force: true });
  try {
    await assert.rejects(t.engine.createSession(t.project.id), /Workspace folder no longer exists/);
    assert.equal(t.store.listSessions().length, 0);
  } finally {
    t.engine.dispose();
  }
});

test("an idle runtime is evicted and the next prompt resumes it without losing the session", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const pidfile = path.join(dir, "pids.txt");
  const prevPid = process.env.FAKE_FX_PIDFILE;
  process.env.FAKE_FX_PIDFILE = pidfile;
  const engine = new Engine({ store, fxPath: FAKE_FX, idleMs: 120 });
  const allEvents: FleetEvent[] = [];
  engine.subscribe((e) => allEvents.push(e));
  const waitForPids = async (n: number) => {
    for (let i = 0; i < 80; i++) {
      try {
        const lines = fs.readFileSync(pidfile, "utf8").trim().split("\n").filter(Boolean);
        if (lines.length >= n) return lines.map(Number);
      } catch {
        // not written yet
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error("timed out waiting for " + n + " fx pid(s)");
  };
  try {
    const project = store.addProject(projectDir);
    const { session } = await engine.createSession(project.id);
    await engine.setConfig(session.id, "mode", "ask");
    const firstPids = await waitForPids(1);
    for (let i = 0; i < 60; i++) {
      try {
        process.kill(firstPids[0], 0);
      } catch {
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.throws(() => process.kill(firstPids[0], 0), /ESRCH/, "idle fx child should exit");

    const events: FleetEvent[] = [];
    engine.subscribe((e) => events.push(e));
    const waiting: Array<(e: FleetEvent) => void> = [];
    const next = (pred: (e: FleetEvent) => boolean, label: string) =>
      new Promise<FleetEvent>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("timed out waiting for " + label)), 8000);
        const check = (e: FleetEvent) => {
          if (!pred(e)) return;
          clearTimeout(timer);
          const i = waiting.indexOf(check);
          if (i >= 0) waiting.splice(i, 1);
          resolve(e);
        };
        waiting.push(check);
        const found = events.find(pred);
        if (found) check(found);
      });
    engine.subscribe((e) => {
      for (const fn of [...waiting]) fn(e);
    });
    await engine.prompt(session.id, "write hello");
    const p1 = await next((e) => e.type === "permission.request", "first permission");
    await engine.resolvePermission(session.id, (p1.data as PermissionData).requestId, "allow_once");
    const p2 = await next((e) => e.type === "permission.request" && e.data.requestId !== (p1.data as PermissionData).requestId, "second permission");
    await engine.resolvePermission(session.id, (p2.data as PermissionData).requestId, "allow_once");
    const gate = await next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "VERIFIED");
    assert.ok((await waitForPids(2)).length >= 2, "a fresh fx child should resume the session");
    assert.equal(store.getSession(session.id)?.status, "idle");
    assert.ok(!events.some((e) => e.type === "notice" && String(e.data.text || "").includes("disconnected")));
    assert.ok(!allEvents.some((e) => e.type === "notice" && String(e.data.text || "").includes("disconnected")));
    assert.ok(!store.readEvents(session.id).some((e) => e.type === "notice" && String(e.data.text || "").includes("disconnected")));
  } finally {
    engine.dispose();
    if (prevPid === undefined) delete process.env.FAKE_FX_PIDFILE;
    else process.env.FAKE_FX_PIDFILE = prevPid;
  }
});

test("detaching a runtime closes the child without closing the fx session, and destroy closes it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const calllog = path.join(dir, "calls.txt");
  const prevLog = process.env.FAKE_FX_CALLLOG;
  process.env.FAKE_FX_CALLLOG = calllog;
  const engine = new Engine({ store, fxPath: FAKE_FX });
  try {
    const project = store.addProject(projectDir);
    const { session } = await engine.createSession(project.id);
    const fxId = session.fxSessionId;
    assert.ok(fxId);
    await engine.closeRuntime(session.id);
    const callsAfterDetach = fs.readFileSync(calllog, "utf8");
    assert.match(callsAfterDetach, /session\/new/);
    assert.ok(!callsAfterDetach.includes("session/close"), "detach must not send session/close");
    const resumed = await engine.attachSession(session.id);
    assert.equal(resumed.ok, true);
    assert.equal(store.getSession(session.id)?.fxSessionId, fxId);
    await engine.closeRuntime(session.id, { destroy: true });
    assert.match(fs.readFileSync(calllog, "utf8"), /session\/close/);
  } finally {
    engine.dispose();
    if (prevLog === undefined) delete process.env.FAKE_FX_CALLLOG;
    else process.env.FAKE_FX_CALLLOG = prevLog;
  }
});

test("a lost fx session falls back to a fresh fx session with a notice", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const project = store.addProject(projectDir);
  store.addSession({ id: "ses_lost", projectId: project.id, fxSessionId: "fake_fx_session_old", title: "Lost", createdAt: 1, updatedAt: 2, status: "idle", turns: 1 });
  const prevFail = process.env.FAKE_FX_FAIL_RESUME;
  process.env.FAKE_FX_FAIL_RESUME = "1";
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const events: FleetEvent[] = [];
  engine.subscribe((e) => events.push(e));
  try {
    const res = await engine.attachSession("ses_lost");
    assert.equal(res.ok, true);
    assert.ok(res.configOptions && res.configOptions.length > 0);
    const updated = store.getSession("ses_lost");
    assert.notEqual(updated?.fxSessionId, "fake_fx_session_old");
    assert.match(String(updated?.fxSessionId), /^fake_fx_new_/);
    const notice = events.find((e) => e.type === "notice" && /could not resume/i.test(String(e.data.text || "")));
    assert.ok(notice, "a notice explains the fresh context");
  } finally {
    engine.dispose();
    if (prevFail === undefined) delete process.env.FAKE_FX_FAIL_RESUME;
    else process.env.FAKE_FX_FAIL_RESUME = prevFail;
  }
});

test("a pending permission keeps the runtime alive past the idle window", async () => {
  const t = setup({ idleMs: 60 });
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await new Promise((r) => setTimeout(r, 140));
    await t.engine.prompt(session.id, "write hello");
    const p1 = await t.next((e) => e.type === "permission.request", "first permission");
    await new Promise((r) => setTimeout(r, 160));
    await t.engine.resolvePermission(session.id, (p1.data as PermissionData).requestId, "allow_once");
    const p2 = await t.next((e) => e.type === "permission.request" && e.data.requestId !== (p1.data as PermissionData).requestId, "second permission");
    await new Promise((r) => setTimeout(r, 160));
    await t.engine.resolvePermission(session.id, (p2.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "VERIFIED");
    assert.ok(!t.events.some((e) => e.type === "notice" && /disconnected/i.test(String(e.data.text || ""))));
  } finally {
    t.engine.dispose();
  }
});

test("compact in flight is not evicted by an idle timer", async () => {
  const prev = process.env.FAKE_FX_COMPACT_DELAY;
  process.env.FAKE_FX_COMPACT_DELAY = "250";
  const t = setup({ idleMs: 80 });
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const compacting = t.engine.compact(session.id);
    await new Promise((r) => setTimeout(r, 140));
    const res = await compacting;
    assert.equal(res.ok, true);
    assert.ok(t.events.some((e) => e.type === "notice" && e.data.text === "Context compacted."));
  } finally {
    t.engine.dispose();
    if (prev === undefined) delete process.env.FAKE_FX_COMPACT_DELAY;
    else process.env.FAKE_FX_COMPACT_DELAY = prev;
  }
});

test("closing a runtime does not leave an idle timer that evicts the next attach", async () => {
  const t = setup({ idleMs: 70 });
  const prevDelay = process.env.FAKE_FX_INIT_DELAY;
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "write hello");
    await t.next((e) => e.type === "permission.request", "permission");
    await t.engine.closeRuntime(session.id, { destroy: true });
    process.env.FAKE_FX_INIT_DELAY = "220";
    const attached = t.engine.attachSession(session.id);
    await new Promise((r) => setTimeout(r, 130));
    const res = await attached;
    assert.equal(res.ok, true);
    assert.ok(!t.events.some((e) => e.type === "notice" && /exited|disconnected/i.test(String(e.data.text || ""))));
  } finally {
    if (prevDelay === undefined) delete process.env.FAKE_FX_INIT_DELAY;
    else process.env.FAKE_FX_INIT_DELAY = prevDelay;
    t.engine.dispose();
  }
});

test("a changed tool input clears a stale diff preview", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/diff-flip");
    await t.next((e) => e.type === "gate", "gate");
    const updates = t.events.filter((e) => e.type === "tool.update" || e.type === "tool.call");
    const odd = updates.find((e) => {
      const tool = e.data.tool as ToolState | undefined;
      const input = tool?.rawInput as { odd?: boolean } | undefined;
      return Boolean(input && input.odd);
    });
    assert.ok(odd, "the changed input update was emitted");
    assert.equal((odd.data.tool as ToolState).diff, null);
  } finally {
    t.engine.dispose();
  }
});

test("an in-flight setConfig cannot mutate or persist state after dispose", async () => {
  const prevDelay = process.env.FAKE_FX_CONFIG_DELAY;
  const prevTerm = process.env.FAKE_FX_IGNORE_TERM;
  const prevExit = process.env.FAKE_FX_EXIT_AFTER_CONFIG;
  process.env.FAKE_FX_CONFIG_DELAY = "180";
  process.env.FAKE_FX_IGNORE_TERM = "1";
  process.env.FAKE_FX_EXIT_AFTER_CONFIG = "1";
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const before = t.store.getSession(session.id)?.model;
    const pending = t.engine.setConfig(session.id, "model", "other-model");
    await new Promise((r) => setTimeout(r, 40));
    t.engine.dispose();
    await assert.rejects(pending);
    await new Promise((r) => setTimeout(r, 260));
    assert.equal(t.store.getSession(session.id)?.model, before);
    const disk = JSON.parse(fs.readFileSync(t.store.statePath, "utf8"));
    assert.equal(disk.sessions.find((s: { id: string }) => s.id === session.id)?.model, before);
  } finally {
    t.engine.dispose();
    if (prevDelay === undefined) delete process.env.FAKE_FX_CONFIG_DELAY;
    else process.env.FAKE_FX_CONFIG_DELAY = prevDelay;
    if (prevTerm === undefined) delete process.env.FAKE_FX_IGNORE_TERM;
    else process.env.FAKE_FX_IGNORE_TERM = prevTerm;
    if (prevExit === undefined) delete process.env.FAKE_FX_EXIT_AFTER_CONFIG;
    else process.env.FAKE_FX_EXIT_AFTER_CONFIG = prevExit;
  }
});

test("renaming after dispose does not mutate state", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    t.engine.dispose();
    await assert.rejects(t.engine.rename(session.id, "After shutdown"), /shutting down/);
    assert.equal(t.store.getSession(session.id)?.title, "Untitled run");
  } finally {
    t.engine.dispose();
  }
});

test("destroying an offline session still sends session/close to fx", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const calllog = path.join(dir, "calls.txt");
  const prevLog = process.env.FAKE_FX_CALLLOG;
  process.env.FAKE_FX_CALLLOG = calllog;
  const engine = new Engine({ store, fxPath: FAKE_FX });
  try {
    const project = store.addProject(projectDir);
    const { session } = await engine.createSession(project.id);
    store.updateSession(session.id, { turns: 1 });
    await engine.closeRuntime(session.id);
    assert.ok(!fs.readFileSync(calllog, "utf8").includes("session/close"), "detach does not close the fx session");
    await engine.closeRuntime(session.id, { destroy: true });
    assert.match(fs.readFileSync(calllog, "utf8"), /session\/close/, "destroy closes the saved fx session offline");
    assert.equal(store.getSession(session.id)?.fxSessionId, session.fxSessionId);
  } finally {
    engine.dispose();
    if (prevLog === undefined) delete process.env.FAKE_FX_CALLLOG;
    else process.env.FAKE_FX_CALLLOG = prevLog;
  }
});

test("disposing during a session handshake writes no events after shutdown", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const prevDelay = process.env.FAKE_FX_INIT_DELAY;
  process.env.FAKE_FX_INIT_DELAY = "250";
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const events: FleetEvent[] = [];
  engine.subscribe((e) => events.push(e));
  try {
    const project = store.addProject(projectDir);
    const creating = engine.createSession(project.id);
    await new Promise((r) => setTimeout(r, 40));
    engine.dispose();
    const before = events.length;
    await assert.rejects(creating);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(events.length, before, "no event is emitted after dispose");
    assert.equal(store.listSessions().length, 0, "a failed create leaves no session in memory");
    if (fs.existsSync(store.statePath)) {
      const disk = JSON.parse(fs.readFileSync(store.statePath, "utf8"));
      assert.equal(disk.sessions.length, 0, "a failed create leaves no persisted session");
    }
    for (const s of store.listSessions()) {
      assert.equal(store.readEvents(s.id).length, 0, "no event is logged after dispose");
    }
  } finally {
    engine.dispose();
    if (prevDelay === undefined) delete process.env.FAKE_FX_INIT_DELAY;
    else process.env.FAKE_FX_INIT_DELAY = prevDelay;
  }
});

test("disposing the engine during a running turn writes no events after shutdown", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "write hello");
    await t.next((e) => e.type === "permission.request", "permission");
    const before = t.store.readEvents(session.id).length;
    t.engine.dispose();
    await new Promise((r) => setTimeout(r, 200));
    const after = t.store.readEvents(session.id);
    assert.equal(after.length, before);
  } finally {
    t.engine.dispose();
  }
});

test("inspection-only shell commands are not counted as checks", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/inspect-only");
    const p1 = await t.next((e) => e.type === "permission.request", "write permission");
    await t.engine.resolvePermission(session.id, (p1.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NEEDS_CHECK");
    assert.equal(g.edits.length, 1);
    assert.equal(g.checks.length, 0);
    assert.equal(
      t.events.filter((e) => e.type === "permission.request").length,
      1,
      "the allowlisted cat probe asks no prompt",
    );
    assert.match(g.receiptText, /^approval read_only 0 auto_approval read-only read-only:%20cat$/m);
  } finally {
    t.engine.dispose();
  }
});

test("a write that leaves an existing file byte-identical is not an edit", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "same.txt"), "same\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/noop-write");
    const p1 = await t.next((e) => e.type === "permission.request", "write permission");
    await t.engine.resolvePermission(session.id, (p1.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NO_CHANGES");
    assert.equal(g.edits.length, 0);
    assert.equal(g.checks.length, 0);
  } finally {
    t.engine.dispose();
  }
});

test("a client fs write with identical content records no edit", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "via-fs.txt"), "from fs\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-write");
    const pWrite = await t.next((e) => e.type === "permission.request", "fs write permission");
    await t.engine.resolvePermission(session.id, (pWrite.data as PermissionData).requestId, "allow_once");
    const pShell = await t.next((e) => e.type === "permission.request" && e.data.requestId !== (pWrite.data as PermissionData).requestId, "shell permission");
    await t.engine.resolvePermission(session.id, (pShell.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "CHECK_PASSED");
    assert.equal(g.summary, "Check passed: `node --test`.");
    assert.equal(g.edits.length, 0);
    assert.equal(g.checks.length, 1);
    assert.equal(g.undo, undefined);
  } finally {
    t.engine.dispose();
  }
});

test("check-only pass and fail turns show check results and keep no undo state", async () => {
  for (const [prompt, verdict, summary] of [
    ["/check-only-pass", "CHECK_PASSED", "Check passed: `npm test`."],
    ["/check-only-fail", "CHECK_FAILED", "Check failed: only `greeting` test did not pass; the other test passed."],
  ] as const) {
    const t = setup();
    try {
      const { session } = await createAskSession(t.engine, t.project.id);
      const { turnId } = await t.engine.prompt(session.id, prompt);
      const p = await t.next((e) => e.type === "permission.request", prompt + " permission");
      await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "allow_once");
      const gate = await t.next((e) => e.type === "gate" && e.data.turnId === turnId, prompt + " gate");
      const g = (gate.data as GateData).result;
      assert.equal(g.verdict, verdict, prompt + " verdict");
      assert.equal(g.summary, summary, prompt + " summary");
      assert.equal(g.edits.length, 0, prompt + " edits");
      assert.equal(g.checks.length, 1, prompt + " checks");
      assert.equal(g.undo, undefined, prompt + " no undo");
      await assert.rejects(t.engine.undoTurn(session.id, turnId), /nothing to undo/);
    } finally {
      t.engine.dispose();
    }
  }
});

test("a failing verification command after an edit ends FAILED and names the failing test", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fail-check");
    const p1 = await t.next((e) => e.type === "permission.request", "write permission");
    await t.engine.resolvePermission(session.id, (p1.data as PermissionData).requestId, "allow_once");
    const p2 = await t.next((e) => e.type === "permission.request" && e.data.requestId !== (p1.data as PermissionData).requestId, "shell permission");
    await t.engine.resolvePermission(session.id, (p2.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "FAILED");
    assert.equal(g.summary, "The check failed: only `greeting` test did not pass; the other test passed.");
    assert.equal(g.checks.length, 1);
    assert.equal(g.checks[0].passed, false);
    assert.equal(g.checks[0].exitCode, 1);
  } finally {
    t.engine.dispose();
  }
});

test("a shell command that writes a file is recorded as an edit and needs a check", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/shell-write");
    const p1 = await t.next((e) => e.type === "permission.request", "shell permission");
    await t.engine.resolvePermission(session.id, (p1.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NEEDS_CHECK");
    assert.equal(g.summary, "No check ran after the last edit.");
    assert.equal(g.checks.length, 0);
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].kind, "shell");
    assert.equal(g.edits[0].path, null);
    assert.equal(g.edits[0].exitCode, 0);
    assert.equal(g.edits[0].outcome, "ok");
    assert.match(g.receiptText, /^edit \d+ - shell 0 ok /m);
    assert.match(g.receiptText, /^approval edit 0 user_approval reversible Writes%20files%20inside%20the%20workspace/m);
  } finally {
    t.engine.dispose();
  }
});

test("the agent fs read API refuses secret workspace files", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, ".env"), "TOKEN=secret\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/read-secret");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const text = t.events
      .filter((e) => e.type === "message.delta")
      .map((e) => String(e.data.text || ""))
      .join("");
    assert.ok(text.includes("blocked"), "secret read was refused: " + text);
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
  } finally {
    t.engine.dispose();
  }
});

test("GitHub CLI secret store is refused by ACP reads, ACP writes and snapshots", async () => {
  const t = setup();
  const ghDir = path.join(t.projectDir, ".config", "gh");
  fs.mkdirSync(ghDir, { recursive: true });
  const hosts = path.join(ghDir, "hosts.yml");
  const original = "github.com:\n  oauth_token: gho_example\n";
  fs.writeFileSync(hosts, original);
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const readTurn = await t.engine.prompt(session.id, "/read-gh");
    await t.next((e) => e.type === "gate" && e.data.turnId === readTurn.turnId, "read-gh gate");
    const readText = t.events
      .filter((e) => e.type === "message.delta")
      .map((e) => String(e.data.text || ""))
      .join("");
    assert.match(readText, /blocked/);
    assert.equal(readText.includes("gho_example"), false, "ACP read must not expose the token");

    const fsWriteTurn = await t.engine.prompt(session.id, "/fs-write-gh");
    await t.next((e) => e.type === "gate" && e.data.turnId === fsWriteTurn.turnId, "fs-write-gh gate");
    const fsText = t.events
      .filter((e) => e.type === "message.delta")
      .map((e) => String(e.data.text || ""))
      .join("");
    assert.match(fsText, /blocked/);
    assert.equal(fs.readFileSync(hosts, "utf8"), original, "ACP write must not change the secret file");

    const toolTurn = await t.engine.prompt(session.id, "/write-gh");
    const permission = await t.next((e) => e.type === "permission.request", "write-gh permission");
    const data = permission.data as PermissionData;
    assert.equal(data.tool?.diff ?? null, null, "secret tool write has no preview");
    assert.equal(JSON.stringify(data.tool ?? {}).includes("gho_example"), false, "permission payload must not expose the token");
    await t.engine.resolvePermission(session.id, data.requestId, "allow_once");
    await t.next((e) => e.type === "gate" && e.data.turnId === toolTurn.turnId, "write-gh gate");
    assert.equal(
      t.store.listSnapshots(session.id).some((s) => s.path.includes(".config/gh")),
      false,
      "no snapshot for the secret path",
    );
    assert.equal(fs.readFileSync(hosts, "utf8"), original);

    t.store.saveSnapshot({
      id: "snap_gh_test",
      sessionId: session.id,
      path: ".config/gh/hosts.yml",
      existed: true,
      beforeBase64: Buffer.from(original).toString("base64"),
      size: Buffer.byteLength(original),
      at: 1001,
    });
    await assert.rejects(t.engine.restoreSnapshot(session.id, "snap_gh_test"), (err: any) => err.status === 400 && /secret/i.test(err.message));
    assert.equal(fs.readFileSync(hosts, "utf8"), original);
  } finally {
    t.engine.dispose();
  }
});

test("malformed permission options are rejected before a waiter or card exists", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/permission-malformed");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(t.events.some((e) => e.type === "permission.request"), false);
    assert.equal(t.events.some((e) => e.type === "permission.resolved"), false);
    const text = t.events
      .filter((e) => e.type === "message.delta")
      .map((e) => String(e.data.text || ""))
      .join("");
    assert.match(text, /malformed rejected: -32602/);
    assert.equal(t.store.getSession(session.id)?.status, "idle");
  } finally {
    t.engine.dispose();
  }
});

test("a steer that never gets an answer times out with a notice and is cleaned up", async () => {
  const t = setup({ steerTimeoutMs: 80, cancelGraceMs: 5000 });
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/stuck");
    await t.next((e) => e.type === "turn.started", "turn started");
    await t.engine.steer(session.id, "hang");
    const notice = await t.next((e) => e.type === "notice" && /Steer timed out after 80ms/.test(String(e.data.text || "")), "steer timeout notice", 3000);
    assert.equal(notice.data.tone, "warn");
    await new Promise((resolve) => setTimeout(resolve, 160));
    assert.equal(t.events.filter((e) => e.type === "notice" && /Steer (timed out|failed)/.test(String(e.data.text || ""))).length, 1);
  } finally {
    t.engine.dispose();
  }
});

test("cancelling a turn cleans up a pending steer waiter without a stale timeout notice", async () => {
  const t = setup({ steerTimeoutMs: 80, cancelGraceMs: 5000 });
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/stuck");
    await t.next((e) => e.type === "turn.started", "turn started");
    await t.engine.steer(session.id, "hang");
    await new Promise((resolve) => setTimeout(resolve, 15));
    t.engine.cancel(session.id);
    await new Promise((resolve) => setTimeout(resolve, 180));
    assert.equal(t.events.some((e) => e.type === "notice" && /Steer (timed out|failed)/.test(String(e.data.text || ""))), false);
  } finally {
    t.engine.dispose();
  }
});

test("closing a runtime cleans up a pending steer waiter without a stale timeout notice", async () => {
  const t = setup({ steerTimeoutMs: 80, cancelGraceMs: 5000 });
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/stuck");
    await t.next((e) => e.type === "turn.started", "turn started");
    await t.engine.steer(session.id, "hang");
    await new Promise((resolve) => setTimeout(resolve, 15));
    await t.engine.closeRuntime(session.id);
    await new Promise((resolve) => setTimeout(resolve, 180));
    assert.equal(t.events.some((e) => e.type === "notice" && /Steer (timed out|failed)/.test(String(e.data.text || ""))), false);
  } finally {
    t.engine.dispose();
  }
});

test("agent fs read refuses a file swapped to a symlink before open", async () => {
  const t = setup();
  const file = path.join(t.projectDir, "note.txt");
  const outside = path.join(t.dir, "outside");
  fs.mkdirSync(outside);
  const secret = path.join(outside, "secret.txt");
  fs.writeFileSync(file, "safe\n");
  fs.writeFileSync(secret, "SECRET\n");
  const realOpen = fs.openSync;
  let swapped = false;
  (fs as any).openSync = function (p: fs.PathLike, flags: any, mode?: any) {
    if (!swapped && String(p) === file) {
      swapped = true;
      fs.unlinkSync(file);
      fs.symlinkSync(secret, file);
    }
    return mode === undefined ? realOpen.call(fs, p, flags) : realOpen.call(fs, p, flags, mode);
  };
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-read");
    await t.next((e) => e.type === "gate", "gate");
    const text = t.events
      .filter((e) => e.type === "message.delta")
      .map((e) => String(e.data.text || ""))
      .join("");
    assert.match(text, /read failed:.*symbolic link/i);
    assert.equal(text.includes("SECRET"), false);
    assert.equal(fs.readFileSync(secret, "utf8"), "SECRET\n");
  } finally {
    (fs as any).openSync = realOpen;
    t.engine.dispose();
  }
});

test("a permission still pending when the turn ends is cancelled so cards do not wedge the run", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/permission-then-end");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const evs = t.store.readEvents(session.id);
    assert.ok(evs.some((e) => e.type === "permission.request"));
    const resolved = evs.find((e) => e.type === "permission.resolved");
    assert.equal(resolved?.data.cancelled, true);
    assert.equal(t.store.getSession(session.id)?.status, "idle");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
  } finally {
    t.engine.dispose();
  }
});

test("closeRuntime onlyIfIdle leaves an active or waiting run alone", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "write hello");
    const p1 = await t.next((e) => e.type === "permission.request", "first permission");
    await t.engine.closeRuntime(session.id, { onlyIfIdle: true });
    assert.equal(t.events.some((e) => e.type === "notice" && /disconnected/i.test(String(e.data.text || ""))), false);
    await t.engine.resolvePermission(session.id, (p1.data as PermissionData).requestId, "allow_once");
    const p2 = await t.next((e) => e.type === "permission.request" && e.data.requestId !== (p1.data as PermissionData).requestId, "second permission");
    await t.engine.resolvePermission(session.id, (p2.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "VERIFIED");
    await t.engine.closeRuntime(session.id, { onlyIfIdle: true });
    const res = await t.engine.attachSession(session.id);
    assert.equal(res.ok, true);
  } finally {
    t.engine.dispose();
  }
});

test("a cancelled turn detaches when the engine ignores cancel and the next prompt can start", async () => {
  const t = setup({ cancelGraceMs: 140 });
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const first = await t.engine.prompt(session.id, "/stuck");
    await t.next((e) => e.type === "turn.started" && e.data.turnId === first.turnId, "turn started");
    t.engine.cancel(session.id);
    const ended = await t.next((e) => e.type === "turn.ended" && e.data.turnId === first.turnId, "turn ended", 3000);
    assert.equal(ended.data.stopReason, "cancelled");
    const gate = await t.next((e) => e.type === "gate" && e.data.turnId === first.turnId, "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(t.store.getSession(session.id)?.status, "idle");
    assert.ok(t.events.some((e) => e.type === "notice" && /did not stop in time/i.test(String(e.data.text || ""))));
    const again = await t.engine.prompt(session.id, "/read-secret");
    const nextGate = await t.next((e) => e.type === "gate" && e.data.turnId === again.turnId, "next gate");
    assert.equal((nextGate.data as GateData).result.verdict, "NO_CHANGES");
  } finally {
    t.engine.dispose();
  }
});

test("a write preview computed after completion still records the edit", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "late.txt"), "new\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/late-write");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NEEDS_CHECK");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "late.txt");
  } finally {
    t.engine.dispose();
  }
});

test("a failed shell command that wrote a file is recorded as a shell edit", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/shell-write-fail");
    const p = await t.next((e) => e.type === "permission.request", "shell permission");
    await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NOT VERIFIED");
    assert.equal(g.summary, "The command `echo x > partial.txt; exit 1` failed. The edit is still applied.");
    assert.equal(g.checks.length, 0);
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].kind, "shell");
    assert.equal(g.edits[0].exitCode, 1);
    assert.equal(g.edits[0].outcome, "failed");
    assert.equal(fs.existsSync(path.join(t.projectDir, "partial.txt")), true);
  } finally {
    t.engine.dispose();
  }
});

test("a secret-named symlink to a visible file is still refused", async () => {
  const t = setup();
  fs.mkdirSync(path.join(t.projectDir, "ci"));
  fs.writeFileSync(path.join(t.projectDir, "ci", "config"), "//registry/:_authToken=SECRET\n");
  fs.symlinkSync(path.join(t.projectDir, "ci", "config"), path.join(t.projectDir, ".npmrc"));
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/read-secret-link");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const text = t.events
      .filter((e) => e.type === "message.delta")
      .map((e) => String(e.data.text || ""))
      .join("");
    assert.ok(text.includes("blocked"), "secret symlink read was refused: " + text);
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
  } finally {
    t.engine.dispose();
  }
});

test("a bare client fs write gets one synthetic tool card and one receipt edit", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-bare");
    const p = await t.next((e) => e.type === "permission.request", "fs write permission");
    const w = p.data as PermissionData;
    assert.equal((w.tool?.rawInput as { path?: string } | undefined)?.path, "bare.txt");
    await t.engine.resolvePermission(session.id, w.requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NEEDS_CHECK");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "bare.txt");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "bare.txt"), "utf8"), "bare\n");
    const writeCards = new Set(
      t.events
        .filter((e) => e.type === "tool.call" || e.type === "tool.update")
        .map((e) => e.data.tool as ToolState | undefined)
        .filter((tool): tool is ToolState => Boolean(tool && tool.name === "write_file"))
        .map((tool) => tool.toolCallId),
    );
    assert.equal(writeCards.size, 1, "one synthetic write tool card");
  } finally {
    t.engine.dispose();
  }
});

test("raw input arriving on an in_progress update still records the edit", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "late2.txt"), "new2\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/late-in-progress");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NEEDS_CHECK");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "late2.txt");
  } finally {
    t.engine.dispose();
  }
});

test("a path-only fx edit card picks up the fs write content and diff", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-path-only");
    const p = await t.next((e) => e.type === "permission.request", "fs write permission");
    const d = p.data as PermissionData;
    assert.equal((d.tool?.rawInput as { path?: string; content?: string } | undefined)?.content, "hello from fs\n");
    assert.equal(d.tool?.diff?.path, "note.txt");
    assert.equal(d.tool?.diff?.additions, 1);
    await t.engine.resolvePermission(session.id, d.requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NEEDS_CHECK");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "note.txt");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "note.txt"), "utf8"), "hello from fs\n");
    const writeCards = new Set(
      t.events
        .filter((e) => e.type === "tool.call" || e.type === "tool.update")
        .map((e) => e.data.tool as ToolState | undefined)
        .filter((tool): tool is ToolState => Boolean(tool && tool.name === "write_file"))
        .map((tool) => tool.toolCallId),
    );
    assert.equal(writeCards.size, 1, "one tool card for the path-only edit");
    const completedWrite = t.events.find(
      (e) => e.type === "tool.update" && (e.data.tool as ToolState | undefined)?.status === "completed" && (e.data.tool as ToolState | undefined)?.diff?.path === "note.txt",
    );
    assert.ok(completedWrite, "the completed tool card keeps its diff preview");
  } finally {
    t.engine.dispose();
  }
});

test("a prompt image is sent as an ACP image block, replays on user.message and rejects bad images", async () => {
  const t = setup();
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/image-check", [{ mimeType: "image/png", data: png, name: "dot.png" }]);
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    const user = t.events.find((e) => e.type === "user.message");
    assert.equal((user?.data.images as Array<{ mimeType: string }>)[0]?.mimeType, "image/png");
    assert.equal((user?.data.images as Array<{ name?: string }>)[0]?.name, "dot.png");
    const text = t.events
      .filter((e) => e.type === "message.delta")
      .map((e) => String(e.data.text || ""))
      .join("");
    assert.match(text, /saw 1 image\(s\): image\/png/);
    await assert.rejects(t.engine.prompt(session.id, "/image-check", [{ mimeType: "text/plain", data: png }]), /Unsupported image type/);
    await assert.rejects(t.engine.prompt(session.id, "   "), /Empty prompt/);
    const again = await t.engine.prompt(session.id, "", [{ mimeType: "image/png", data: png }]);
    assert.ok(again.turnId, "an image-only prompt is accepted");
    await t.next((e) => e.type === "gate" && e.data.turnId === again.turnId, "image-only gate");
  } finally {
    t.engine.dispose();
  }
});

test("edit snapshots are saved before writes and can be restored", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "snap.txt"), "old\n");
  fs.writeFileSync(path.join(t.projectDir, "via-fs.txt"), "original\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/snapshot-write");
    const p = await t.next((e) => e.type === "permission.request", "write permission");
    await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "allow_once");
    await t.next((e) => e.type === "gate", "gate");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "snap.txt"), "utf8"), "new\n");
    const snaps = t.store.listSnapshots(session.id);
    const snap = snaps.find((s) => s.path === "snap.txt");
    assert.ok(snap, "a snapshot was saved");
    assert.equal(snap.existed, true);
    assert.equal(snap.size, 4);
    assert.equal(t.store.getSnapshot(session.id, snap.id)?.beforeBase64, Buffer.from("old\n").toString("base64"));
    assert.equal(snap.size, 4);
    const restored = await t.engine.restoreSnapshot(session.id, snap.id);
    assert.equal(restored.ok, true);
    assert.equal(fs.readFileSync(path.join(t.projectDir, "snap.txt"), "utf8"), "old\n");
    assert.ok(t.events.some((e) => e.type === "notice" && /Restored snap\.txt/.test(String(e.data.text || ""))));
    await assert.rejects(t.engine.restoreSnapshot(session.id, "snap_missing"), /Unknown snapshot/);

    const beforeFsSnapshots = t.store.listSnapshots(session.id).length;
    const fsTurn = await t.engine.prompt(session.id, "/fs-write");
    const w = await t.next(
      (e) => e.type === "permission.request" && Boolean((e.data.tool as ToolState | undefined)?.rawInput) && ((e.data.tool as ToolState).rawInput as { path?: string }).path === "via-fs.txt",
      "fs write permission",
    );
    await t.engine.resolvePermission(session.id, (w.data as PermissionData).requestId, "allow_once");
    const s = await t.next((e) => e.type === "permission.request" && e.seq > w.seq, "shell permission");
    await t.engine.resolvePermission(session.id, (s.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate" && e.data.turnId === fsTurn.turnId, "fs gate");
    assert.equal((gate.data as GateData).result.edits[0].path, "via-fs.txt");
    const fsSnap = t.store.listSnapshots(session.id).find((x) => x.path === "via-fs.txt");
    assert.ok(fsSnap, "fs write has a snapshot: " + t.store.listSnapshots(session.id).length + " vs " + beforeFsSnapshots);
    await t.engine.restoreSnapshot(session.id, fsSnap.id);
    assert.equal(fs.readFileSync(path.join(t.projectDir, "via-fs.txt"), "utf8"), "original\n");
  } finally {
    t.engine.dispose();
  }
});

test("snapshots preserve binary bytes, restore created files, and refuse symlink/secret targets", async () => {
  const t = setup();
  const original = Buffer.from([0xff, 0x00, 0xfe, 0x41, 0x80, 0x42]);
  fs.writeFileSync(path.join(t.projectDir, "bin.dat"), original);
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/snapshot-binary");
    const p = await t.next((e) => e.type === "permission.request", "write permission");
    await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NEEDS_CHECK");
    const writtenBin = fs.readFileSync(path.join(t.projectDir, "bin.dat"));
    assert.equal(writtenBin.length, 3);
    assert.equal(writtenBin.equals(Buffer.from([0x31, 0x32, 0x0a])), true);
    const snap = t.store.listSnapshots(session.id).find((s) => s.path === "bin.dat");
    assert.ok(snap);
    assert.equal(t.store.getSnapshot(session.id, snap.id)?.beforeBase64, original.toString("base64"));
    await t.engine.restoreSnapshot(session.id, snap.id);
    const restoredBin = fs.readFileSync(path.join(t.projectDir, "bin.dat"));
    assert.equal(restoredBin.length, original.length);
    assert.equal(restoredBin.equals(original), true);

    const created = path.join(t.projectDir, "created-later.txt");
    fs.writeFileSync(created, "later\n");
    t.store.saveSnapshot({ id: "snap_created_test", sessionId: session.id, path: "created-later.txt", existed: false, beforeBase64: null, size: 0, at: 999 });
    await t.engine.restoreSnapshot(session.id, "snap_created_test");
    assert.equal(fs.existsSync(created), false, "restoring a created file removes it");

    const sibling = path.join(t.projectDir, "other.txt");
    fs.writeFileSync(sibling, "keep\n");
    fs.writeFileSync(path.join(t.projectDir, "linked.txt"), "old\n");
    t.store.saveSnapshot({
      id: "snap_link_test",
      sessionId: session.id,
      path: "linked.txt",
      existed: true,
      beforeBase64: Buffer.from("old\n").toString("base64"),
      size: 4,
      at: 1000,
    });
    fs.unlinkSync(path.join(t.projectDir, "linked.txt"));
    fs.symlinkSync(sibling, path.join(t.projectDir, "linked.txt"));
    await assert.rejects(t.engine.restoreSnapshot(session.id, "snap_link_test"), (err: any) => err.status === 400 && /symlink/i.test(err.message));
    assert.equal(fs.readFileSync(sibling, "utf8"), "keep\n");
    assert.equal(fs.lstatSync(path.join(t.projectDir, "linked.txt")).isSymbolicLink(), true);

    fs.writeFileSync(path.join(t.projectDir, ".npmrc"), "x\n");
    t.store.saveSnapshot({
      id: "snap_secret_test",
      sessionId: session.id,
      path: ".npmrc",
      existed: true,
      beforeBase64: Buffer.from("x\n").toString("base64"),
      size: 2,
      at: 1001,
    });
    await assert.rejects(t.engine.restoreSnapshot(session.id, "snap_secret_test"), (err: any) => err.status === 400 && /secret/i.test(err.message));
  } finally {
    t.engine.dispose();
  }
});

test("repeated auto-mode writes to one file keep a snapshot for each write", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.setConfig(session.id, "mode", "auto");
    await t.engine.prompt(session.id, "/fs-auto-twice");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NEEDS_CHECK");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "auto-two.txt"), "utf8"), "two\n");
    const snaps = t.store.listSnapshots(session.id).filter((s) => s.path === "auto-two.txt");
    assert.equal(snaps.length, 2);
    assert.equal(snaps.filter((s) => s.existed).length, 1);
    assert.equal(snaps.find((s) => s.existed)?.size, 4);
    const kept = snaps.find((s) => s.existed)!;
    await t.engine.restoreSnapshot(session.id, kept.id);
    assert.equal(fs.readFileSync(path.join(t.projectDir, "auto-two.txt"), "utf8"), "one\n");
    const created = snaps.find((s) => !s.existed)!;
    await t.engine.restoreSnapshot(session.id, created.id);
    assert.equal(fs.existsSync(path.join(t.projectDir, "auto-two.txt")), false);
  } finally {
    t.engine.dispose();
  }
});

test("files over 2 MB are not snapshotted", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "via-fs.txt"), Buffer.alloc(2 * 1024 * 1024 + 1, 0x61));
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-write");
    const w = await t.next((e) => e.type === "permission.request", "fs write permission");
    await t.engine.resolvePermission(session.id, (w.data as PermissionData).requestId, "allow_once");
    const s = await t.next((e) => e.type === "permission.request" && e.seq > w.seq, "shell permission");
    await t.engine.resolvePermission(session.id, (s.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "VERIFIED");
    assert.equal(t.store.listSnapshots(session.id).some((snap) => snap.path === "via-fs.txt"), false);
  } finally {
    t.engine.dispose();
  }
});

test("a no-op tool write keeps no snapshot", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "same.txt"), "same\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/noop-write");
    const p = await t.next((e) => e.type === "permission.request", "write permission");
    assert.equal(t.store.listSnapshots(session.id).length, 0, "preview must not save a snapshot");
    await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(t.store.listSnapshots(session.id).filter((s) => s.path === "same.txt").length, 0);
  } finally {
    t.engine.dispose();
  }
});

test("a rejected tool write leaves no snapshot or restore point", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "write hello");
    const p = await t.next((e) => e.type === "permission.request", "write permission");
    assert.equal(t.store.listSnapshots(session.id).length, 0, "pending preview must not save a snapshot");
    await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "reject_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(fs.existsSync(path.join(t.projectDir, "hello.txt")), false);
    assert.equal(t.store.listSnapshots(session.id).length, 0);
    assert.equal(
      t.events.some((e) => e.type === "notice" && /Restored hello\.txt/.test(String(e.data.text || ""))),
      false,
      "a rejected write has no restore point or notice",
    );
  } finally {
    t.engine.dispose();
  }
});

test("a pending write snapshots the bytes changed while it waited, read at execution", async () => {
  const t = setup();
  const target = path.join(t.projectDir, "snap.txt");
  fs.writeFileSync(target, "v1\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/snapshot-write");
    const p = await t.next((e) => e.type === "permission.request", "write permission");
    assert.equal(t.store.listSnapshots(session.id).length, 0, "preview must not save v1 before approval");
    fs.writeFileSync(target, "v2-external\n");
    await t.engine.resolvePermission(session.id, (p.data as PermissionData).requestId, "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.edits[0].path, "snap.txt");
    const snaps = t.store.listSnapshots(session.id).filter((s) => s.path === "snap.txt");
    assert.equal(snaps.length, 1);
    assert.equal(
      t.store.getSnapshot(session.id, snaps[0].id)?.beforeBase64,
      Buffer.from("v2-external\n").toString("base64"),
      "the snapshot holds the bytes read at execution time",
    );
    await t.engine.restoreSnapshot(session.id, snaps[0].id);
    assert.equal(fs.readFileSync(target, "utf8"), "v2-external\n");
  } finally {
    t.engine.dispose();
  }
});

test("events emitted after a session is removed are dropped without recreating its log", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    assert.equal(t.store.removeSession(session.id), true);
    const before = t.events.length;
    t.engine.emit(session.id, "notice", { text: "late async notice" });
    assert.equal(t.events.length, before);
    assert.equal(fs.existsSync(t.store.sessionLogPath(session.id)), false);
  } finally {
    t.engine.dispose();
  }
});

test("a session reattaches through session/resume after the engine restarts", async () => {
  const t = setup();
  let second: Engine | null = null;
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    t.engine.dispose();
    second = new Engine({ store: t.store, fxPath: FAKE_FX });
    const res = await second.attachSession(session.id);
    assert.equal(res.ok, true);
    assert.equal(res.configOptions?.find((o) => o.id === "model")?.currentValue, "gpt-6-luna");
  } finally {
    second?.dispose();
  }
});

test("a session prompt uses the saved vault path and an invalid configured vault fails visibly", async () => {
  const t = setup();
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-vault-"));
  const prompts = path.join(t.dir, "prompts.jsonl");
  const prevPrompt = process.env.FAKE_FX_PROMPT_FILE;
  process.env.FAKE_FX_PROMPT_FILE = prompts;
  try {
    fs.writeFileSync(path.join(vault, "decisions.md"), "## Now\n- D-7 custom vault path works\n");
    t.store.setVaultPath(vault);
    const { session } = await createAskSession(t.engine, t.project.id);
    assert.ok(session.id);
    const lines = fs
      .readFileSync(prompts, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Array<{ type: string; text?: string }>);
    const promptText = lines.flat().map((block) => block.text || "").join("\n");
    assert.match(promptText, /D-7 custom vault path works/);
    assert.doesNotMatch(promptText, /\((?:decisions|lessons)\.md not available\)/);

    const missing = path.join(t.dir, "missing-vault");
    t.store.setVaultPath(missing);
    await assert.rejects(() => t.engine.createSession(t.project.id), /Vault setting does not exist/);
    assert.ok(
      t.events.some((e) => e.type === "session.error" && /Vault setting does not exist/.test(String(e.data.message || ""))),
      "the invalid vault error is emitted visibly",
    );
  } finally {
    if (prevPrompt === undefined) delete process.env.FAKE_FX_PROMPT_FILE;
    else process.env.FAKE_FX_PROMPT_FILE = prevPrompt;
    fs.rmSync(vault, { recursive: true, force: true });
    t.engine.dispose();
  }
});
