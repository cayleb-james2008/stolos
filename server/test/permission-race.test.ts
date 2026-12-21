import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { createHttpServer } from "../src/server.ts";
import type { FleetEvent, PermissionResolvedData } from "../src/types.ts";
import { createAskSession } from "./ask.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

type PermissionData = { requestId: string };

type HttpResult = { status: number; text: string };

function request(
  port: number,
  method: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: string } = {},
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: url, method, headers: opts.headers || {} }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d.toString()));
      res.on("end", () => resolve({ status: res.statusCode || 0, text }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

async function waitForFile(file: string, timeout = 3000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (fs.existsSync(file)) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for " + file);
}

function restoreEnv(name: string, previous: string | undefined): void {
  if (previous === undefined) delete process.env[name];
  else process.env[name] = previous;
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-permission-race-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const kernelDir = path.join(dir, "kernels");
  fs.mkdirSync(kernelDir);
  const marker = path.join(dir, "policy-started");
  const fakePolicy = path.join(kernelDir, "fleet-policy");
  fs.writeFileSync(
    fakePolicy,
    "#!/bin/sh\nprintf started > " + JSON.stringify(marker) + "\nsleep 0.4\necho allow\necho once\necho reversible\necho 'Edits a workspace file; a snapshot is saved before the write.'\n",
  );
  fs.chmodSync(fakePolicy, 0o755);
  const previousPolicy = process.env.FLEET_IDE_RATTLE_POLICY;
  const previousCore = process.env.FLEET_IDE_RATTLE_CORE;
  const previousCompactDelay = process.env.FAKE_FX_COMPACT_DELAY;
  process.env.FLEET_IDE_RATTLE_POLICY = fakePolicy;
  process.env.FLEET_IDE_RATTLE_CORE = path.join(kernelDir, "no-such-gate");
  delete process.env.FAKE_FX_COMPACT_DELAY;
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const server = createHttpServer({ engine, store, staticDir: path.join(dir, "web"), port: 1 });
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
  const project = store.addProject(projectDir);
  return {
    dir,
    projectDir,
    marker,
    store,
    engine,
    server,
    events,
    next,
    project,
    previousPolicy,
    previousCore,
    previousCompactDelay,
  };
}

type TestContext = ReturnType<typeof setup>;

async function cleanup(t: TestContext): Promise<void> {
  restoreEnv("FLEET_IDE_RATTLE_POLICY", t.previousPolicy);
  restoreEnv("FLEET_IDE_RATTLE_CORE", t.previousCore);
  restoreEnv("FAKE_FX_COMPACT_DELAY", t.previousCompactDelay);
  await t.engine.dispose();
  await new Promise<void>((resolve) => t.server.close(() => resolve()));
  fs.rmSync(t.dir, { recursive: true, force: true });
}

async function startApproval(t: TestContext) {
  await new Promise<void>((resolve) => t.server.listen(0, "127.0.0.1", resolve));
  const port = (t.server.address() as { port: number }).port;
  const host = "127.0.0.1:" + port;
  const { session } = await createAskSession(t.engine, t.project.id);
  await t.engine.prompt(session.id, "/fs-write");
  const perm = await t.next(
    (e) => e.sessionId === session.id && e.type === "permission.request",
    "fs write permission",
  );
  const requestId = (perm.data as PermissionData).requestId;
  const approval = request(port, "POST", `/api/sessions/${encodeURIComponent(session.id)}/permission`, {
    headers: { host, "content-type": "application/json" },
    body: JSON.stringify({ requestId, optionId: "allow_once" }),
  });
  await waitForFile(t.marker);
  return { session, requestId, approval };
}

function assertSingleCancelled(t: TestContext, sessionId: string, requestId: string): void {
  const resolved = t.events.filter((e) => e.type === "permission.resolved" && e.data.requestId === requestId);
  assert.equal(resolved.length, 1, "exactly one permission.resolved event");
  assert.equal((resolved[0].data as PermissionResolvedData).cancelled, true);
  const logged = t.store.readEvents(sessionId).filter((e) => e.type === "permission.resolved" && e.data.requestId === requestId);
  assert.equal(logged.length, 1, "exactly one permission.resolved in the persisted log");
  assert.equal(fs.existsSync(path.join(t.projectDir, "via-fs.txt")), false, "cancelled write must not create a file");
  const rt = (t.engine as any).runtimes.get(sessionId);
  assert.equal(rt?.permissions?.size ?? 0, 0, "no open permission request remains");
}

async function assertApprovalOk(approval: Promise<HttpResult>): Promise<void> {
  const res = await approval;
  assert.equal(res.status, 200, "permission route must not answer HTTP 500: " + res.text);
  assert.deepEqual(JSON.parse(res.text), { ok: true });
}

test("closing the runtime during a slow policy check settles the approval once and writes no file", async () => {
  const t = setup();
  try {
    const { session, requestId, approval } = await startApproval(t);
    await t.engine.closeRuntime(session.id);
    await assertApprovalOk(approval);
    assertSingleCancelled(t, session.id, requestId);
  } finally {
    await cleanup(t);
  }
});

test("cancelling the turn during a slow policy check settles the approval once and writes no file", async () => {
  const t = setup();
  try {
    const { session, requestId, approval } = await startApproval(t);
    assert.deepEqual(t.engine.cancel(session.id), { ok: true });
    await assertApprovalOk(approval);
    assertSingleCancelled(t, session.id, requestId);
  } finally {
    await cleanup(t);
  }
});

test("a connection exit during a slow policy check settles the approval once and writes no file", async () => {
  const t = setup();
  try {
    const { session, requestId, approval } = await startApproval(t);
    const rt = (t.engine as any).runtimes.get(session.id);
    rt.conn.proc.kill("SIGKILL");
    await t.next(
      (e) => e.sessionId === session.id && e.type === "turn.ended" && e.data.stopReason === "connection_lost",
      "turn ended after connection exit",
    );
    await assertApprovalOk(approval);
    assertSingleCancelled(t, session.id, requestId);
  } finally {
    await cleanup(t);
  }
});

test("a reconnect during a slow policy check keeps the old approval cancelled and writes no file on the new connection", async () => {
  const t = setup();
  try {
    const { session, requestId, approval } = await startApproval(t);
    const rt = (t.engine as any).runtimes.get(session.id);
    rt.conn.proc.kill("SIGKILL");
    await t.next(
      (e) => e.sessionId === session.id && e.type === "turn.ended" && e.data.stopReason === "connection_lost",
      "turn ended after connection exit",
    );
    process.env.FAKE_FX_COMPACT_DELAY = "1200";
    const reconnected = await t.engine.prompt(session.id, "/compact");
    await assertApprovalOk(approval);
    assertSingleCancelled(t, session.id, requestId);
    await t.next((e) => e.sessionId === session.id && e.type === "gate" && e.data.turnId === reconnected.turnId, "reconnected gate");
  } finally {
    await cleanup(t);
  }
});
