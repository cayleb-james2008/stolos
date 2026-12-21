import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import type { FleetEvent, GateResult, PermissionResolvedData } from "../src/types.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type PermData = { requestId: string; doorClass?: string; doorReason?: string };

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-readonly-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const events: FleetEvent[] = [];
  engine.subscribe((e) => events.push(e));
  const project = store.addProject(projectDir);
  const close = async () => {
    engine.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { dir, projectDir, store, engine, events, project, close };
}

type T = Awaited<ReturnType<typeof setup>>;

function pending(t: T, sessionId: string) {
  const reqs = t.events.filter((e) => e.sessionId === sessionId && e.type === "permission.request");
  const done = new Set(t.events.filter((e) => e.type === "permission.resolved").map((e) => e.data.requestId));
  return reqs.find((e) => !done.has(e.data.requestId)) || null;
}

async function nextPending(t: T, sessionId: string, timeout = 8000): Promise<PermData> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = pending(t, sessionId);
    if (found) return found.data as PermData;
    await sleep(20);
  }
  throw new Error("timed out waiting for a pending permission request");
}

async function waitGate(t: T, turnId: string, timeout = 12000): Promise<GateResult> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const ended = t.events.find((e) => e.type === "turn.ended" && e.data.turnId === turnId);
    const gate = t.events.find((e) => e.type === "gate" && e.data.turnId === turnId);
    if (ended && gate) return (gate.data as { result: GateResult }).result;
    await sleep(25);
  }
  throw new Error("timed out waiting for turn " + turnId);
}

test("git status, git diff and pwd run with no prompt and leave receipt lines naming the read-only rule", async () => {
  const t = await setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    const turn = await t.engine.prompt(session.id, "/read-only");
    const gate = await waitGate(t, turn.turnId);
    assert.equal(t.events.filter((e) => e.type === "permission.request").length, 0, "no prompt for read-only commands");
    const resolved = t.events.filter(
      (e): e is FleetEvent & { data: PermissionResolvedData } => e.type === "permission.resolved",
    );
    assert.equal(resolved.length, 5, "every read-only run is recorded in replay");
    assert.ok(resolved.every((e) => e.data.approval === "auto_approval" && e.data.doorClass === "read-only"));
    assert.ok(resolved.some((e) => e.data.doorReason === "read-only: git status"));
    assert.ok(resolved.some((e) => e.data.doorReason === "read-only: git diff"));
    assert.ok(resolved.some((e) => e.data.doorReason === "read-only: pwd"));
    assert.equal(gate.verdict, "NO_CHANGES", "read-only commands are not checks or edits");
    const lines = gate.receiptText.split("\n");
    assert.equal(lines.filter((l) => l.startsWith("read_only ")).length, 5, "each read-only run is in the receipt");
    assert.equal(lines.filter((l) => l.startsWith("approval read_only ")).length, 5);
    assert.match(gate.receiptText, /^approval read_only 0 auto_approval read-only read-only:%20git%20status$/m);
    assert.match(gate.receiptText, /^read_only 0 \d+ git%20status read-only:%20git%20status 0 ok$/m);
    assert.match(gate.receiptText, /^approval read_only 3 auto_approval read-only read-only:%20git%20diff$/m);
    assert.match(gate.receiptText, /^approval read_only 4 auto_approval read-only read-only:%20git%20status$/m);
  } finally {
    await t.close();
  }
});

test("rm, git push, outside redirection, find -delete, bash -c and unknown commands still prompt and refuse a batch grant", async () => {
  const t = await setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    const turn = await t.engine.prompt(session.id, "/read-only-oneway");
    const expected = [
      "Shell delete cannot be undone automatically and may target files outside the workspace.",
      "Pushes commits to a remote; the remote state cannot be undone.",
      "Shell command cannot be classified as safe and reversible.",
      "Shell delete cannot be undone automatically and may target files outside the workspace.",
      "Shell command cannot be classified as safe and reversible.",
      "Shell command cannot be classified as safe and reversible.",
    ];
    const seen: string[] = [];
    for (const reason of expected) {
      const req = await nextPending(t, session.id);
      assert.equal(req.doorClass, "one-way");
      assert.equal(req.doorReason, reason);
      seen.push(req.doorReason || "");
      if (seen.length === 1) {
        await assert.rejects(
          () => t.engine.resolvePermission(session.id, req.requestId, "allow_once", { grantReversible: true }),
          (err: Error & { status?: number }) => err.status === 400,
        );
        assert.equal(pending(t, session.id)?.data.requestId, req.requestId, "one-way request stays open");
      }
      await t.engine.resolvePermission(session.id, req.requestId, "allow_once");
    }
    await waitGate(t, turn.turnId);
    assert.equal(t.events.filter((e) => e.type === "permission.request").length, 6, "no one-way door ran without a prompt");
    const resolved = t.events.filter(
      (e): e is FleetEvent & { data: PermissionResolvedData } => e.type === "permission.resolved",
    );
    assert.equal(resolved.length, 6);
    assert.ok(resolved.every((e) => e.data.approval === "user_approval" && e.data.doorClass === "one-way"));
    assert.equal(t.events.filter((e) => e.type === "permission.grant").length, 0);
  } finally {
    await t.close();
  }
});

test("after a batch grant, read-only commands auto-allow with batch_approval receipt lines", async () => {
  const t = await setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    const turn = await t.engine.prompt(session.id, "/read-only-grant");
    const first = await nextPending(t, session.id);
    assert.equal(first.doorClass, "reversible");
    assert.equal(
      (await t.engine.resolvePermission(session.id, first.requestId, "allow_once", { grantReversible: true })).ok,
      true,
    );
    const gate = await waitGate(t, turn.turnId);
    assert.equal(t.events.filter((e) => e.type === "permission.request").length, 1, "only the edit prompt is shown");
    const resolved = t.events.filter(
      (e): e is FleetEvent & { data: PermissionResolvedData } => e.type === "permission.resolved",
    );
    const readOnly = resolved.filter((e) => e.data.doorClass === "read-only");
    assert.equal(readOnly.length, 5);
    assert.ok(readOnly.every((e) => e.data.approval === "batch_approval"));
    assert.match(gate.receiptText, /^approval read_only 0 batch_approval read-only read-only:%20git%20status$/m);
    assert.match(gate.receiptText, /^approval edit 0 batch_approval reversible /m);
    assert.equal(gate.edits.length, 1);
    assert.equal(fs.readFileSync(path.join(t.projectDir, "grant-read-only.txt"), "utf8"), "granted\n");
  } finally {
    await t.close();
  }
});
