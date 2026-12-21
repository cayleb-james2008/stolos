import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { policyInfo } from "../src/policy.ts";
import type { FleetEvent, PermissionResolvedData, ToolState } from "../src/types.ts";
import { createAskSession } from "./ask.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

type PermissionData = { requestId: string; options: Array<{ kind: string }>; tool: ToolState | null };
type GateData = { result: { verdict: string } };

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-policy-events-"));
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

test("permission.resolved records the Rattle policy source and binary hash on both paths", async () => {
  const t = setup();
  const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-policy-fake-"));
  const fake = path.join(fakeDir, "fleet-policy");
  fs.writeFileSync(fake, "#!/bin/sh\necho allow\necho once\necho reversible\necho 'Edits a workspace file; a snapshot is saved before the write.'\nexit 0\n");
  fs.chmodSync(fake, 0o755);
  const previous = process.env.FLEET_IDE_RATTLE_POLICY;
  process.env.FLEET_IDE_RATTLE_POLICY = fake;
  const expectedHash = policyInfo().hash;
  try {
    assert.ok(expectedHash && /^[0-9a-f]{16}$/.test(expectedHash), "fake policy binary has a hash");
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-write");
    const pWrite = await t.next((e) => e.type === "permission.request", "fs write permission");
    const w = pWrite.data as PermissionData;
    await t.engine.resolvePermission(session.id, w.requestId, "allow_once");
    const firstResolved = await t.next(
      (e) => e.type === "permission.resolved" && e.data.requestId === w.requestId,
      "fs write resolved",
    );
    const pShell = await t.next(
      (e) => e.type === "permission.request" && e.data.requestId !== w.requestId,
      "shell permission",
    );
    await t.engine.resolvePermission(session.id, (pShell.data as PermissionData).requestId, "allow_once");
    const secondResolved = await t.next(
      (e) => e.type === "permission.resolved" && e.data.requestId === (pShell.data as PermissionData).requestId,
      "shell resolved",
    );
    await t.next((e) => e.type === "gate", "gate");
    for (const [name, ev] of [["fs write", firstResolved], ["shell", secondResolved]] as const) {
      const data = ev.data as PermissionResolvedData;
      assert.equal(data.source, "rattle", name + " source");
      assert.equal(data.policyHash, expectedHash, name + " hash matches policy binary");
    }
    assert.equal((t.events.find((e) => e.type === "gate")?.data as GateData).result.verdict, "VERIFIED");
    // Stored event log persists the fields too.
    const logged = t.store.readEvents(session.id).filter((e) => e.type === "permission.resolved");
    assert.equal(logged.length, 2);
    assert.ok(logged.every((e) => (e.data as PermissionResolvedData).source === "rattle" && (e.data as PermissionResolvedData).policyHash === expectedHash));
  } finally {
    if (previous === undefined) delete process.env.FLEET_IDE_RATTLE_POLICY;
    else process.env.FLEET_IDE_RATTLE_POLICY = previous;
    t.engine.dispose();
    fs.rmSync(fakeDir, { recursive: true, force: true });
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("permission.resolved records the TS mirror source and omits policyHash on fallback", async () => {
  const t = setup();
  const missing = path.join(t.dir, "no-such-policy-binary");
  const previous = process.env.FLEET_IDE_RATTLE_POLICY;
  process.env.FLEET_IDE_RATTLE_POLICY = missing;
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/shell-write");
    const pShell = await t.next((e) => e.type === "permission.request", "shell permission");
    const requestId = (pShell.data as PermissionData).requestId;
    await t.engine.resolvePermission(session.id, requestId, "allow_once");
    const resolved = await t.next(
      (e) => e.type === "permission.resolved" && e.data.requestId === requestId,
      "shell resolved",
    );
    const gate = await t.next((e) => e.type === "gate", "gate");
    const data = resolved.data as PermissionResolvedData;
    assert.equal(data.source, "ts");
    assert.equal(data.policyHash, undefined);
    assert.equal("policyHash" in data, false, "mirror event does not invent a hash");
    assert.equal((gate.data as GateData).result.verdict, "NEEDS_CHECK");
  } finally {
    if (previous === undefined) delete process.env.FLEET_IDE_RATTLE_POLICY;
    else process.env.FLEET_IDE_RATTLE_POLICY = previous;
    t.engine.dispose();
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});
