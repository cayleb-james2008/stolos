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

type Res = { status: number; headers: http.IncomingHttpHeaders; text: string };

function request(port: number, method: string, url: string, opts: { headers?: Record<string, string>; body?: string } = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: url, method, headers: opts.headers || {} }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d.toString()));
      res.on("end", () => resolve({ status: res.statusCode || 0, headers: res.headers, text }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

function openSse(port: number): { waitFor: (needle: string, timeout: number) => Promise<string>; close: () => void } {
  let text = "";
  const waiters: Array<() => void> = [];
  let response: http.IncomingMessage | null = null;
  const req = http.request(
    { host: "127.0.0.1", port, path: "/api/events", method: "GET", headers: { host: "127.0.0.1:" + port } },
    (res) => {
      response = res;
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        text += chunk;
        for (const wake of waiters.splice(0)) wake();
      });
      res.on("error", () => {});
    },
  );
  req.on("error", () => {});
  req.end();
  return {
    waitFor: (needle, timeout) =>
      new Promise<string>((resolve, reject) => {
        const started = Date.now();
        const check = () => {
          if (text.includes(needle)) return resolve(text);
          if (Date.now() - started > timeout) return reject(new Error("SSE frame not received in " + timeout + " ms: " + needle));
          waiters.push(check);
          const timer = setTimeout(() => {
            const idx = waiters.indexOf(check);
            if (idx >= 0) waiters.splice(idx, 1);
            check();
          }, 50);
          timer.unref?.();
        };
        check();
      }),
    close: () => {
      req.destroy();
      response?.destroy();
    },
  };
}

async function waitForFile(dir: string, timeout = 2000): Promise<string> {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try {
      const files = fs.readdirSync(dir).filter((f) => f.endsWith(".txt"));
      if (files.length) return path.join(dir, files[0]);
    } catch {
      // directory not created yet
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("Temp request file was not created in " + dir);
}

test("slow policy and gate kernels do not block HTTP or SSE and fall back after their timeout bounds", { timeout: 30000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-bridge-async-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const kernelDir = path.join(dir, "kernels");
  fs.mkdirSync(kernelDir);
  const fakePolicy = path.join(kernelDir, "fleet-policy");
  const fakeGate = path.join(kernelDir, "fleet-gate");
  for (const fake of [fakePolicy, fakeGate]) {
    fs.writeFileSync(fake, "#!/bin/sh\nexec sleep 12\necho allow\necho once\n");
    fs.chmodSync(fake, 0o755);
  }
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const server = createHttpServer({ engine, store, staticDir: path.join(dir, "web"), port: 1 });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const host = "127.0.0.1:" + port;
  const jsonHeaders = { host, "content-type": "application/json" };
  const prevPolicy = process.env.FLEET_IDE_RATTLE_POLICY;
  const prevCore = process.env.FLEET_IDE_RATTLE_CORE;
  process.env.FLEET_IDE_RATTLE_POLICY = fakePolicy;
  process.env.FLEET_IDE_RATTLE_CORE = fakeGate;
  const events: FleetEvent[] = [];
  const wake: Array<() => void> = [];
  engine.subscribe((e) => {
    events.push(e);
    for (const fn of wake.splice(0)) fn();
  });
  const waitEvent = (pred: (e: FleetEvent) => boolean, label: string, timeout = 12000): Promise<FleetEvent> =>
    new Promise((resolve, reject) => {
      const started = Date.now();
      const check = () => {
        const found = events.find(pred);
        if (found) return resolve(found);
        if (Date.now() - started > timeout) return reject(new Error("Timed out waiting for " + label));
        wake.push(check);
        const timer = setTimeout(() => {
          const idx = wake.indexOf(check);
          if (idx >= 0) wake.splice(idx, 1);
          check();
        }, 100);
        timer.unref?.();
      };
      check();
    });
  let sse: ReturnType<typeof openSse> | null = null;
  try {
    const project = store.addProject(projectDir);
    const { session: gateSession } = await engine.createSession(project.id);
    const { session: policySession } = await engine.createSession(project.id);
    await engine.setConfig(policySession.id, "mode", "ask");

    // Start a turn whose gate evaluation will use the slow gate kernel.
    const gateStartedAt = Date.now();
    await engine.prompt(gateSession.id, "/image-check");
    await waitEvent((e) => e.sessionId === gateSession.id && e.type === "turn.ended", "turn.ended");
    const gateTmp = path.join(store.dir, "gate-tmp");
    const gateTempFile = await waitForFile(gateTmp);

    // Later gate evaluations use the normal missing-kernel fallback so cleanup is fast; the slow
    // gate invocation already started above and keeps its temp file until the 8s timeout.
    process.env.FLEET_IDE_RATTLE_CORE = path.join(kernelDir, "missing-gate");

    // Start a turn that asks for permission, then answer through the real HTTP route while the
    // policy kernel sleeps past its 5s bound.
    await engine.prompt(policySession.id, "/shell-write");
    const permissionEvent = await waitEvent(
      (e) => e.sessionId === policySession.id && e.type === "permission.request",
      "permission.request",
    );
    const permission = permissionEvent.data as { requestId: string; options: Array<{ optionId: string; kind: string }> };
    const allowOnce = permission.options.find((o) => o.kind === "allow_once") || permission.options[0];
    const policyStartedAt = Date.now();
    const permissionResponse = request(port, "POST", "/api/sessions/" + policySession.id + "/permission", {
      headers: jsonHeaders,
      body: JSON.stringify({ requestId: permission.requestId, optionId: allowOnce.optionId }),
    });
    const policyTmp = path.join(kernelDir, "tmp");
    const policyTempFile = await waitForFile(policyTmp);
    assert.equal(fs.existsSync(gateTempFile), true, "gate evaluation is still pending");
    assert.equal(fs.existsSync(policyTempFile), true, "policy evaluation is still pending");

    // While both slow evaluations are pending, HTTP and SSE requests must still complete promptly.
    const healthStarted = Date.now();
    const health = await request(port, "GET", "/api/health", { headers: { host } });
    assert.equal(health.status, 200);
    assert.ok(Date.now() - healthStarted < 1000, "GET /api/health answered during bridge evaluation");
    const stateStarted = Date.now();
    const state = await request(port, "GET", "/api/state", { headers: { host } });
    assert.equal(state.status, 200);
    assert.ok(Date.now() - stateStarted < 1000, "GET /api/state answered during bridge evaluation");

    const sseStarted = Date.now();
    sse = openSse(port);
    await sse.waitFor("event: hello", 1000);
    const createStarted = Date.now();
    const created = await request(port, "POST", "/api/sessions", {
      headers: jsonHeaders,
      body: JSON.stringify({ projectId: project.id }),
    });
    assert.equal(created.status, 201);
    await sse.waitFor("session.created", 2000);
    assert.ok(Date.now() - sseStarted < 2500, "SSE delivered hello and a live event during bridge evaluation");
    assert.ok(Date.now() - createStarted < 2000, "creating a session and its SSE event answered during bridge evaluation");
    assert.ok(Date.now() - policyStartedAt < 4500, "HTTP/SSE checks finished before the slow policy timeout");
    assert.equal(fs.existsSync(policyTempFile), true, "policy evaluation still pending after HTTP/SSE work");
    assert.equal(fs.existsSync(gateTempFile), true, "gate evaluation still pending after HTTP/SSE work");

    const permissionRes = await permissionResponse;
    const policyElapsed = Date.now() - policyStartedAt;
    assert.equal(permissionRes.status, 200);
    assert.deepEqual(JSON.parse(permissionRes.text), { ok: true });
    assert.ok(policyElapsed >= 4500 && policyElapsed < 10000, "policy timed out near the 5s bound, elapsed " + policyElapsed + " ms");
    const resolved = events.find(
      (e) => e.sessionId === policySession.id && e.type === "permission.resolved" && e.data.requestId === permission.requestId,
    );
    assert.ok(resolved, "permission.resolved was emitted");
    const resolvedData = resolved.data as PermissionResolvedData;
    assert.equal(resolvedData.source, "ts", "policy timeout falls back to the TS mirror");
    assert.equal(resolvedData.cancelled, false, "TS mirror allows allow_once");
    assert.equal("policyHash" in resolvedData, false);
    assert.deepEqual(fs.readdirSync(policyTmp).filter((f) => f.endsWith(".txt")), [], "policy temp file cleaned after timeout");

    const gateEvent = await waitEvent((e) => e.sessionId === gateSession.id && e.type === "gate", "gate");
    const gateElapsed = Date.now() - gateStartedAt;
    assert.ok(gateElapsed >= 7000 && gateElapsed < 15000, "gate timed out near the 8s bound, elapsed " + gateElapsed + " ms");
    const gateResult = (gateEvent.data as { result: { source: string; verdict: string; coreHash?: string } }).result;
    assert.equal(gateResult.source, "ts", "gate timeout falls back to the TS mirror");
    assert.equal(gateResult.verdict, "NO_CHANGES");
    assert.equal(gateResult.coreHash, undefined);
    assert.deepEqual(fs.readdirSync(gateTmp).filter((f) => f.endsWith(".txt")), [], "gate temp file cleaned after timeout");
  } finally {
    sse?.close();
    if (prevPolicy === undefined) delete process.env.FLEET_IDE_RATTLE_POLICY;
    else process.env.FLEET_IDE_RATTLE_POLICY = prevPolicy;
    if (prevCore === undefined) delete process.env.FLEET_IDE_RATTLE_CORE;
    else process.env.FLEET_IDE_RATTLE_CORE = prevCore;
    engine.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
