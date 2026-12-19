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
