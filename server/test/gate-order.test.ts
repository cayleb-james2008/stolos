import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { reduceEvents } from "../../web/src/lib/reduce.ts";
import type { ProofItem } from "../../web/src/lib/reduce.ts";
import type { FleetEvent, GateResult } from "../../web/src/lib/types.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

function restoreEnv(name: string, previous: string | undefined): void {
  if (previous === undefined) delete process.env[name];
  else process.env[name] = previous;
}

async function waitForFile(file: string, timeout = 3000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (fs.existsSync(file)) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for " + file);
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-gate-order-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const kernelDir = path.join(dir, "kernels");
  fs.mkdirSync(kernelDir);
  const marker = path.join(dir, "slow-gate-started");
  const fakeGate = path.join(kernelDir, "fleet-gate");
  fs.writeFileSync(
    fakeGate,
    "#!/bin/sh\n" +
      "if grep -q '^edit ' \"$1\" 2>/dev/null; then\n" +
      "  printf started > " + JSON.stringify(marker) + "\n" +
      "  sleep 0.6\n" +
      "  echo VERIFIED\n" +
      "  echo verified\n" +
      "else\n" +
      "  echo NO_CHANGES\n" +
      "  echo unchanged\n" +
      "fi\n",
  );
  fs.chmodSync(fakeGate, 0o755);
  const previousCore = process.env.FLEET_IDE_RATTLE_CORE;
  const previousPolicy = process.env.FLEET_IDE_RATTLE_POLICY;
  process.env.FLEET_IDE_RATTLE_CORE = fakeGate;
  process.env.FLEET_IDE_RATTLE_POLICY = path.join(kernelDir, "no-such-policy");
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const events: FleetEvent[] = [];
  const waiting: Array<{ pred: (e: FleetEvent) => boolean; resolve: (e: FleetEvent) => void; timer: NodeJS.Timeout }> = [];
  engine.subscribe((e) => {
    events.push(e as unknown as FleetEvent);
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (waiting[i].pred(events[events.length - 1])) {
        clearTimeout(waiting[i].timer);
        waiting[i].resolve(events[events.length - 1]);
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
  return { dir, projectDir, marker, store, engine, events, next, project, previousCore, previousPolicy };
}

test("gate evaluation and emission stay in turn order after a slow gate for an earlier turn", async () => {
  const t = setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.setConfig(session.id, "mode", "auto");
    const turnA = await t.engine.prompt(session.id, "/fs-auto-twice");
    await t.next((e) => e.type === "turn.ended" && e.data.turnId === turnA.turnId, "turn A ended");
    await waitForFile(t.marker);
    const turnB = await t.engine.prompt(session.id, "/compact");
    await Promise.all([
      t.next((e) => e.type === "gate" && e.data.turnId === turnA.turnId, "turn A gate"),
      t.next((e) => e.type === "gate" && e.data.turnId === turnB.turnId, "turn B gate"),
    ]);
    const gates = t.events.filter(
      (e) => e.type === "gate" && (e.data.turnId === turnA.turnId || e.data.turnId === turnB.turnId),
    );
    assert.deepEqual(
      gates.map((e) => e.data.turnId),
      [turnA.turnId, turnB.turnId],
      "gate events emit in turn order",
    );
    assert.deepEqual(
      gates.map((e) => (e.data.result as GateResult).verdict),
      ["VERIFIED", "NO_CHANGES"],
      "verdicts stay unchanged",
    );

    const persisted = t.store.readEvents(session.id).filter((e) => e.type === "gate");
    assert.deepEqual(
      persisted.map((e) => e.data.turnId),
      [turnA.turnId, turnB.turnId],
      "gate events persist in turn order",
    );
    const reduced = reduceEvents(persisted as unknown as FleetEvent[]);
    const proofs = reduced.items.filter((it): it is ProofItem => it.kind === "proof");
    assert.deepEqual(
      proofs.map((p) => p.turnId),
      [turnA.turnId, turnB.turnId],
      "proof cards stay in turn order",
    );
    assert.equal(reduced.gate?.verdict, "NO_CHANGES", "the latest reduced gate is turn B's verdict");
  } finally {
    restoreEnv("FLEET_IDE_RATTLE_CORE", t.previousCore);
    restoreEnv("FLEET_IDE_RATTLE_POLICY", t.previousPolicy);
    await t.engine.dispose();
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});
