import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import type { FleetEvent, GateResult, ToolState } from "../src/types.ts";
import { createAskSession } from "./ask.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

type PermissionData = { requestId: string; options: Array<{ kind: string }>; tool: ToolState | null };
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

test("fs/write_text_file refuses secret files in auto mode without a snapshot", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "credentials.json"), "ORIGINAL\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.setConfig(session.id, "mode", "auto");
    await t.engine.prompt(session.id, "/fs-secret-write");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "credentials.json"), "utf8"), "ORIGINAL\n");
    assert.equal(t.store.listSnapshots(session.id).some((s) => s.path === "credentials.json"), false);
    assert.equal(t.events.some((e) => e.type === "permission.request"), false);
  } finally {
    t.engine.dispose();
  }
});

test("fs/write_text_file refuses secret files in ask mode before any permission card", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "credentials.json"), "ORIGINAL\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-secret-write");
    const gate = await t.next((e) => e.type === "gate", "gate", 4000);
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "credentials.json"), "utf8"), "ORIGINAL\n");
    assert.equal(t.events.some((e) => e.type === "permission.request"), false);
  } finally {
    t.engine.dispose();
  }
});

test("snapshot restore is refused while a turn is running and allowed after it ends", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "restore-me.txt"), "current\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    t.store.saveSnapshot({
      id: "snap_turn_guard",
      sessionId: session.id,
      path: "restore-me.txt",
      existed: true,
      beforeBase64: Buffer.from("previous\n").toString("base64"),
      size: 9,
      at: 1001,
    });
    await t.engine.prompt(session.id, "/fs-write");
    const w = await t.next((e) => e.type === "permission.request", "fs write permission");
    await assert.rejects(
      t.engine.restoreSnapshot(session.id, "snap_turn_guard"),
      (err: any) => err.status === 409,
    );
    assert.equal(fs.readFileSync(path.join(t.projectDir, "restore-me.txt"), "utf8"), "current\n");
    await t.engine.resolvePermission(session.id, (w.data as PermissionData).requestId, "allow_once");
    const s = await t.next((e) => e.type === "permission.request" && e.seq > w.seq, "shell permission");
    await t.engine.resolvePermission(session.id, (s.data as PermissionData).requestId, "allow_once");
    await t.next((e) => e.type === "gate", "gate");
    await t.engine.restoreSnapshot(session.id, "snap_turn_guard");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "restore-me.txt"), "utf8"), "previous\n");
  } finally {
    t.engine.dispose();
  }
});

test("snapshot restore refuses a corrupt payload instead of truncating the target", async () => {
  const t = setup();
  fs.writeFileSync(path.join(t.projectDir, "restore-me.txt"), "keep\n");
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    t.store.saveSnapshot({
      id: "snap_corrupt",
      sessionId: session.id,
      path: "restore-me.txt",
      existed: true,
      beforeBase64: null,
      size: 5,
      at: 1001,
    });
    await assert.rejects(
      t.engine.restoreSnapshot(session.id, "snap_corrupt"),
      (err: any) => err.status === 400 && /snapshot/i.test(err.message),
    );
    assert.equal(fs.readFileSync(path.join(t.projectDir, "restore-me.txt"), "utf8"), "keep\n");
  } finally {
    t.engine.dispose();
  }
});
test("fx readiness is reported true only for an existing executable binary", () => {
  const t = setup();
  try {
    assert.equal((t.engine.getState().fx as { ready?: boolean }).ready, true);
  } finally {
    t.engine.dispose();
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-engine-"));
  try {
    const store2 = new Store(path.join(dir, "data"));
    store2.load();
    const missing = new Engine({ store: store2, fxPath: path.join(dir, "no-such-fx") });
    try {
      assert.equal((missing.getState().fx as { ready?: boolean }).ready, false);
    } finally {
      missing.dispose();
    }
    const nonExecutablePath = path.join(dir, "fx-not-executable");
    fs.writeFileSync(nonExecutablePath, "#!/bin/sh\nexit 0\n");
    fs.chmodSync(nonExecutablePath, 0o644);
    const nonExecutable = new Engine({ store: store2, fxPath: nonExecutablePath });
    try {
      assert.equal((nonExecutable.getState().fx as { ready?: boolean }).ready, false);
    } finally {
      nonExecutable.dispose();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
