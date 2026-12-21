import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import type { FleetEvent, GateResult } from "../src/types.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

export type ContractHarness = ReturnType<typeof setupContractEngine>;

export function setupContractEngine() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-contract-"));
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
    cleanup() {
      engine.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function runTurnWithApprovals(
  h: ContractHarness,
  sessionId: string,
  text: string,
  timeoutMs = 8000,
): Promise<{ turnId: string; gate: GateResult; turnEvents: FleetEvent[] }> {
  const start = h.events.length;
  const { turnId } = await h.engine.prompt(sessionId, text);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const gateEvent = h.events.find((e) => e.type === "gate" && e.data.turnId === turnId);
    if (gateEvent) {
      const turnEvents = h.events.slice(start);
      return { turnId, gate: gateEvent.data.result as GateResult, turnEvents };
    }
    const resolved = new Set(h.events.filter((e) => e.type === "permission.resolved").map((e) => e.data.requestId));
    const pending = h.events.find((e) => e.type === "permission.request" && !resolved.has(e.data.requestId));
    if (pending) await h.engine.resolvePermission(sessionId, String(pending.data.requestId), "allow_once");
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("turn did not finish: " + text);
}
