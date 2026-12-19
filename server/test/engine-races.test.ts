import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import type { FleetEvent, GateResult, ToolState } from "../src/types.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

type GateData = { result: GateResult };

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

function restoreEnv(name: string, prev: string | undefined): void {
  if (prev === undefined) delete process.env[name];
  else process.env[name] = prev;
}

test("a prompt issued during destroy-close is refused instead of resurrecting the run", async () => {
  const t = setup();
  const prevDelay = process.env.FAKE_FX_INIT_DELAY;
  try {
    const { session } = await t.engine.createSession(t.project.id);
    const warm = await t.engine.prompt(session.id, "/compact");
    await t.next((e) => e.type === "gate" && e.data.turnId === warm.turnId, "warmup gate");
    await t.engine.closeRuntime(session.id, {}); // detach: runtime gone, record stays with turns=1

    process.env.FAKE_FX_INIT_DELAY = "1500"; // widen the offline-close window deterministically
    const destroying = t.engine.closeRuntime(session.id, { destroy: true });
    await assert.rejects(t.engine.prompt(session.id, "/compact"), /being removed/);
    await destroying;
    assert.ok(t.store.getSession(session.id), "record removal is the caller's job, not the engine's");

    restoreEnv("FAKE_FX_INIT_DELAY", prevDelay);
    const turn = await t.engine.prompt(session.id, "/compact");
    assert.ok(turn.turnId);
    await t.next((e) => e.type === "gate" && e.data.turnId === turn.turnId, "post-close gate");
  } finally {
    restoreEnv("FAKE_FX_INIT_DELAY", prevDelay);
    t.engine.dispose();
  }
});

test("a prompt is refused while compact is in flight, and a second compact too", async () => {
  const t = setup();
  const prevDelay = process.env.FAKE_FX_COMPACT_DELAY;
  try {
    process.env.FAKE_FX_COMPACT_DELAY = "1500"; // before createSession: the fake reads env at spawn time
    const { session } = await t.engine.createSession(t.project.id);
    const compacting = t.engine.compact(session.id);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await assert.rejects(t.engine.prompt(session.id, "/compact"), /in flight/);
    await assert.rejects(t.engine.compact(session.id), /in flight/);
    restoreEnv("FAKE_FX_COMPACT_DELAY", prevDelay);
    const res = await compacting;
    assert.equal(res.ok, true);

    const turn = await t.engine.prompt(session.id, "/compact");
    assert.ok(turn.turnId);
    const gate = await t.next((e) => e.type === "gate" && e.data.turnId === turn.turnId, "gate");
    assert.equal((gate.data as GateData).result.edits.length, 0);
  } finally {
    restoreEnv("FAKE_FX_COMPACT_DELAY", prevDelay);
    t.engine.dispose();
  }
});