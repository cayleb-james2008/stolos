import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { isOpenToolStatus } from "../src/tool-recovery.ts";
import { parseReceipt } from "../src/gate.ts";
import type { FleetEvent, GateResult, ToolState } from "../src/types.ts";
import { createAskSession } from "./ask.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

type PermissionData = { requestId: string; options: Array<{ kind: string }>; tool: ToolState | null };
type GateData = { result: GateResult };

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-tool-honesty-"));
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

function latestTools(events: FleetEvent[]): ToolState[] {
  const map = new Map<string, ToolState>();
  for (const ev of events) {
    if (ev.type !== "tool.call" && ev.type !== "tool.update") continue;
    const tool = ev.data.tool as ToolState | undefined;
    if (tool?.toolCallId) map.set(tool.toolCallId, tool);
  }
  return [...map.values()];
}

function toolText(tool: ToolState): string {
  return JSON.stringify(tool.content ?? "");
}

test("a tool still pending when its turn ends becomes failed on replay, with the gate unchanged", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/permission-then-end");
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");

    const replay = t.engine.eventsFor(session.id);
    const tools = latestTools(replay);
    assert.equal(tools.length, 1);
    assert.equal(tools[0].status, "failed");
    assert.match(toolText(tools[0]), /turn ended before this step finished/i);
    assert.equal(tools.some((tool) => isOpenToolStatus(tool.status)), false);
  } finally {
    t.engine.dispose();
  }
});

test("cancelling a turn with a pending tool fails that step with cancelled wording", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "write hello and check it");
    const pending = await t.next((e) => e.type === "permission.request", "permission");
    const pendingToolId = ((pending.data as PermissionData).tool as ToolState).toolCallId;
    t.engine.cancel(session.id);
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");

    const tools = latestTools(t.engine.eventsFor(session.id));
    const tool = tools.find((x) => x.toolCallId === pendingToolId);
    assert.ok(tool, "the pending tool is still in the transcript");
    assert.equal(tool.status, "failed");
    assert.match(toolText(tool), /cancelled before this step finished/i);
  } finally {
    t.engine.dispose();
  }
});

test("closing the runtime during a pending tool fails that step once with disconnected wording", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/shell-write");
    const pending = await t.next((e) => e.type === "permission.request", "permission");
    const pendingToolId = ((pending.data as PermissionData).tool as ToolState).toolCallId;
    await t.engine.closeRuntime(session.id);
    const closed = await t.next((e) => e.type === "gate", "closed gate");
    assert.equal((closed.data as GateData).result.verdict, "NO_CHANGES");

    const events = t.engine.eventsFor(session.id);
    const tool = latestTools(events).find((x) => x.toolCallId === pendingToolId);
    assert.ok(tool, "the pending tool is still in the transcript");
    assert.equal(tool.status, "failed");
    assert.match(toolText(tool), /engine disconnected before this step finished/i);
    const failedUpdates = events.filter(
      (e) => e.type === "tool.update" && (e.data.tool as ToolState | undefined)?.toolCallId === pendingToolId && (e.data.tool as ToolState).status === "failed",
    );
    assert.equal(failedUpdates.length, 1, "the pending tool gets one failed update");
  } finally {
    t.engine.dispose();
  }
});

test("cancelling while a synthetic fs write waits fails it once without a second turn-end failure", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/fs-write");
    const pending = await t.next((e) => e.type === "permission.request", "fs write permission");
    const pendingToolId = ((pending.data as PermissionData).tool as ToolState).toolCallId;
    t.engine.cancel(session.id);
    const gate = await t.next((e) => e.type === "gate", "gate");
    assert.equal((gate.data as GateData).result.verdict, "NO_CHANGES");
    assert.equal(fs.existsSync(path.join(t.projectDir, "via-fs.txt")), false);

    const events = t.engine.eventsFor(session.id);
    const tool = latestTools(events).find((x) => x.toolCallId === pendingToolId);
    assert.ok(tool, "the synthetic fs write card is still in the transcript");
    assert.equal(tool.status, "failed");
    assert.match(toolText(tool), /Write cancelled/);
    const failedUpdates = events.filter(
      (e) => e.type === "tool.update" && (e.data.tool as ToolState | undefined)?.toolCallId === pendingToolId && (e.data.tool as ToolState).status === "failed",
    );
    assert.equal(failedUpdates.length, 1, "the fs write card is failed once, not overwritten by turn-end recovery");
  } finally {
    t.engine.dispose();
  }
});

test("daemon restart recovery marks open persisted tools failed and leaves finished tools alone", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-tool-recovery-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const dataDir = path.join(dir, "data");
  const store = new Store(dataDir);
  store.load();
  const project = store.addProject(projectDir);
  store.addSession({
    id: "ses_recover",
    projectId: project.id,
    fxSessionId: "fake_fx_session_1",
    title: "Recovered",
    createdAt: 1,
    updatedAt: 2,
    status: "running",
    turns: 1,
  });
  store.appendEvent({ seq: 1, at: 10, sessionId: "ses_recover", type: "turn.started", data: { turnId: "turn_1", at: 10 } });
  store.appendEvent({
    seq: 2,
    at: 11,
    sessionId: "ses_recover",
    type: "tool.call",
    data: { tool: { toolCallId: "call_open", name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: { command: "npm test" } } },
  });
  store.appendEvent({
    seq: 3,
    at: 12,
    sessionId: "ses_recover",
    type: "tool.call",
    data: { tool: { toolCallId: "call_done", name: "write_file", title: "Writing", kind: "edit", status: "completed", rawInput: { path: "a.txt" } } },
  });
  store.appendEvent({
    seq: 4,
    at: 13,
    sessionId: "ses_recover",
    type: "tool.call",
    data: { tool: { toolCallId: "call_unfinished", name: "shell", title: "Running", kind: "execute", status: "pending", rawInput: { command: "npm run lint" } } },
  });
  store.appendEvent({
    seq: 5,
    at: 14,
    sessionId: "ses_recover",
    type: "tool.update",
    data: { tool: { toolCallId: "call_unfinished", name: "shell", title: "Running", kind: "execute", status: "completed", rawInput: { command: "npm run lint" } } },
  });
  // A second idle session with only an abandoned open tool still gets cleaned up on start.
  store.addSession({
    id: "ses_idle_stale",
    projectId: project.id,
    fxSessionId: "fake_fx_session_2",
    title: "Stale card",
    createdAt: 1,
    updatedAt: 2,
    status: "idle",
    turns: 1,
  });
  store.appendEvent({
    seq: 6,
    at: 20,
    sessionId: "ses_idle_stale",
    type: "tool.call",
    data: { tool: { toolCallId: "call_stale", name: "shell", title: "Running", kind: "execute", status: "in_progress", rawInput: { command: "pytest" } } },
  });
  store.saveNow();

  const reloaded = new Store(dataDir);
  reloaded.load();
  const engine = new Engine({ store: reloaded, fxPath: FAKE_FX });
  try {
    const recoveredEvents = reloaded.readEvents("ses_recover");
    const ended = recoveredEvents.find((e) => e.type === "turn.ended");
    assert.equal(ended?.data.stopReason, "connection_lost");
    const recoveredTools = latestTools(recoveredEvents);
    const open = recoveredTools.find((x) => x.toolCallId === "call_open");
    assert.equal(open?.status, "failed");
    assert.match(toolText(open!), /Fleet restarted before this step finished/);
    assert.equal(open?.rawInput && (open.rawInput as { command?: string }).command, "npm test");
    assert.equal(recoveredTools.find((x) => x.toolCallId === "call_done")?.status, "completed");
    assert.equal(recoveredTools.find((x) => x.toolCallId === "call_unfinished")?.status, "completed");
    assert.equal(recoveredEvents.some((e) => e.type === "tool.update" && (e.data.tool as ToolState).toolCallId === "call_done"), false);
    assert.ok(recoveredEvents.every((e, i) => i === 0 || e.seq > recoveredEvents[i - 1].seq));

    const staleEvents = reloaded.readEvents("ses_idle_stale");
    assert.equal(staleEvents.some((e) => e.type === "turn.ended"), false);
    const staleTool = latestTools(staleEvents).find((x) => x.toolCallId === "call_stale");
    assert.equal(staleTool?.status, "failed");
    assert.match(toolText(staleTool!), /Fleet restarted before this step finished/);
    assert.equal(reloaded.getSession("ses_recover")?.status, "idle");
    // Failing an abandoned card on an already-idle session must not bump it to the top of the sidebar.
    assert.equal(reloaded.getSession("ses_idle_stale")?.updatedAt, 2);
    assert.equal(staleEvents.some((e) => e.type === "session.updated"), false);
  } finally {
    engine.dispose();
  }
});

test("a malicious ACP tool kind is sanitized and cannot forge a check in the receipt", async () => {
  const t = setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    await t.engine.prompt(session.id, "/forged-kind");
    const gate = await t.next((e) => e.type === "gate", "gate");
    const g = (gate.data as GateData).result;
    assert.equal(g.verdict, "NEEDS_CHECK");
    assert.deepEqual(parseReceipt(g.receiptText || "").checks, []);
    assert.ok(!String(g.receiptText).split("\n").some((line) => line.startsWith("check 999999")));
    const tool = latestTools(t.engine.eventsFor(session.id))[0];
    assert.equal(tool.kind, "edit");
  } finally {
    t.engine.dispose();
  }
});
