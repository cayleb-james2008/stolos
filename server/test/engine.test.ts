import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { coreInfo } from "../src/gate.ts";
import type { FleetEvent } from "../src/types.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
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
    const { session } = await t.engine.createSession(t.project.id);
    assert.ok(session.fxSessionId);
    const turn = await t.engine.prompt(session.id, "write hello and check it");
    assert.ok(turn.turnId);

    const p1 = await t.next((e) => e.type === "permission.request", "first permission");
    assert.equal((p1.data as any).options[0].kind, "allow_once");
    assert.equal((p1.data.tool as any).rawInput.path, "hello.txt");
    t.engine.resolvePermission(session.id, String(p1.data.requestId), "allow_once");

    const p2 = await t.next((e) => e.type === "permission.request" && e.data.requestId !== p1.data.requestId, "second permission");
    assert.equal((p2.data as any).options[0].kind, "allow_once");
    t.engine.resolvePermission(session.id, String(p2.data.requestId), "allow_once");

    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = gate.data.result as any;
    assert.equal(g.verdict, "VERIFIED");
    assert.equal(g.source, coreInfo().exists ? "rattle" : "ts");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "hello.txt");
    assert.equal(g.checks.length, 1);
    assert.equal(g.checks[0].passed, true);
    assert.equal(g.checks[0].command, "cat hello.txt");
    assert.match(g.receiptText, /fleet-gate-receipt v1/);

    const logged = t.store.readEvents(session.id);
    assert.ok(logged.some((e) => e.type === "permission.request"));
    assert.ok(logged.some((e) => e.type === "permission.resolved"));
    assert.ok(logged.some((e) => e.type === "gate"));
    const userMsg = logged.find((e) => e.type === "user.message");
    assert.equal(userMsg?.data.text, "write hello and check it");
    assert.ok(logged.findIndex((e) => e.type === "user.message") < logged.findIndex((e) => e.type === "turn.started"));
    assert.ok(t.events.some((e) => e.type === "session.updated" && (e.data.session as any)?.title === "write hello and check it"));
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
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "write hello");
    const p1 = await t.next((e) => e.type === "permission.request", "permission");
    t.engine.resolvePermission(session.id, String(p1.data.requestId), "reject_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = gate.data.result as any;
    assert.equal(g.verdict, "NO_CHANGES");
    assert.equal(g.edits.length, 0);
    const ended = t.events.find((e) => e.type === "turn.ended");
    assert.equal(ended?.data.stopReason, "cancelled");
  } finally {
    t.engine.dispose();
  }
});

test("a client fs write is recorded in the receipt as an edit", async () => {
  const t = setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "/fs-write");
    const p = await t.next((e) => e.type === "permission.request", "permission");
    t.engine.resolvePermission(session.id, String(p.data.requestId), "allow_once");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = gate.data.result as any;
    assert.equal(g.verdict, "VERIFIED");
    assert.equal(g.edits.length, 1);
    assert.equal(g.edits[0].path, "via-fs.txt");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "via-fs.txt"), "utf8"), "from fs\n");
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

test("two concurrent prompts on an unattached session start one turn and one runtime", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const project = store.addProject(projectDir);
  store.addSession({ id: "ses_race", projectId: project.id, fxSessionId: "fake_fx_session_1", title: "Race", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  const engine = new Engine({ store, fxPath: FAKE_FX });
  try {
    const settled = await Promise.allSettled([engine.prompt("ses_race", "first"), engine.prompt("ses_race", "second")]);
    assert.equal(settled.filter((r) => r.status === "fulfilled").length, 1);
    const bad = settled.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    assert.equal(bad.length, 1);
    assert.match(String(bad[0].reason?.message || bad[0].reason), /already running/i);
    const evs = store.readEvents("ses_race");
    assert.equal(evs.filter((e) => e.type === "turn.started").length, 1);
    assert.equal(evs.filter((e) => e.type === "user.message").length, 1);
  } finally {
    engine.dispose();
  }
});

test("renaming a session updates the title without starting a turn", async () => {
  const t = setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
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

test("a session reattaches through session/resume after the engine restarts", async () => {
  const t = setup();
  let second: Engine | null = null;
  try {
    const { session } = await t.engine.createSession(t.project.id);
    t.engine.dispose();
    second = new Engine({ store: t.store, fxPath: FAKE_FX });
    const res = await second.attachSession(session.id);
    assert.equal(res.ok, true);
    assert.equal(res.configOptions?.find((o) => o.id === "model")?.currentValue, "gpt-6-luna");
  } finally {
    second?.dispose();
  }
});
