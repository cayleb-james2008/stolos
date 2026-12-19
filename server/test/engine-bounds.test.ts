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
type ToolData = { tool: ToolState };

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

test("prompt text over 256 KB is refused before it reaches the engine or the log", async () => {
  const t = setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await assert.rejects(t.engine.prompt(session.id, "x".repeat(300_000)), /too large/);
    assert.equal(t.events.some((e) => e.type === "user.message"), false);
  } finally {
    t.engine.dispose();
  }
});

test("fs/read_text_file refuses a file over 2 MB instead of reading it whole", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "big.bin"), Buffer.alloc(3 * 1024 * 1024, 0x61));
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "/fs-read-big");
    const ended = await t.next((e) => e.type === "turn.ended", "turn end");
    assert.equal(ended.data.stopReason, "error");
  } finally {
    t.engine.dispose();
  }
});

test("tool output over the cap is truncated at ingest but still proves the check", async () => {
  const t = setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.setConfig(session.id, "mode", "auto");
    await t.engine.prompt(session.id, "/big-output");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "VERIFIED");
    const updates = t.events.filter(
      (e) => e.type === "tool.update" && (e.data as ToolData).tool?.rawOutput !== undefined,
    );
    assert.ok(updates.length > 0, "a tool update was emitted");
    const raw = (updates[updates.length - 1].data as ToolData).tool.rawOutput as { stdout?: string };
    assert.equal(typeof raw.stdout, "string");
    assert.ok((raw.stdout as string).length < 260_000, "stdout capped, got " + (raw.stdout as string).length);
    assert.match(raw.stdout as string, /all checks passed/);
  } finally {
    t.engine.dispose();
  }
});