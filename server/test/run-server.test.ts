// Model choice and allowance, and the whole thing over HTTP. The model services are a stand-in.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { createHttpServer } from "../src/server.ts";
import { searchRuns } from "../src/run-search.ts";
import type { Connections } from "../src/connections.ts";
import { fixture, skip, goodEdit } from "./run-harness.ts";

function services(state: { ready?: boolean } = {}) {
  const calls: string[] = [];
  const saved: string[] = [];
  const connections = {
    list: async () => [
      {
        id: "opencode-go",
        name: "OpenCode Go",
        state: state.ready === false ? "needs-key" : "ready",
        models: [],
        usage: [],
      },
    ],
    saveKey: async (id: string, key: string) => (saved.push(id + ":" + key.length), { id, name: "OpenCode Go", state: "ready", models: [] }),
    forget: async (id: string) => void saved.push("forgot " + id),
    fxSettings: async () => ({ json: { provider: "codex", marker: "stolos-settings" }, env: [] }),
    fxModel: (_c: string, model: string) => ({ provider: "go-chat", model }),
    proxy: async (req: http.IncomingMessage, res: http.ServerResponse, at: { runId: string; connection: string }) => {
      calls.push(at.runId + " " + at.connection);
      req.resume();
      res.writeHead(200);
      res.end("{}");
    },
  } as unknown as Connections;
  return { connections, calls, saved, state };
}

test("fx gets Stolos' own settings and a run token; the model call reaches the proxy", { skip }, async (t) => {
  const s = services();
  const f = await fixture(t, { connections: s.connections });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "glm-9" });
  await f.go({ do: [{ model: "opencode-go" }] });
  const started = f.notes("session/new")[0];
  assert.equal(started.token, true);
  assert.equal(started.settings.marker, "stolos-settings");
  assert.equal(f.notes("model")[0].status, 200);
  assert.deepEqual(s.calls, [f.id + " opencode-go"]);
});

test("Whole computer on a connected service: fx sees Stolos' settings, his own file stays", { skip }, async (t) => {
  const s = services();
  const f = await fixture(t, { connections: s.connections });
  await f.runs.setConfig(f.id, "mode", "full-access");
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "glm-9" });
  await f.go({ do: [] });
  const started = f.notes("session/new")[0];
  assert.equal(started.settings.marker, "stolos-settings");
  assert.equal(started.token, true);
  assert.ok(!fs.readFileSync(path.join(os.homedir(), ".fx", "settings.json"), "utf8").includes("stolos-settings"));
});

test("picking a model sets provider, model, effort in that order and new runs start with it", { skip }, async (t) => {
  const s = services();
  const f = await fixture(t, { connections: s.connections });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "glm-9", effort: "high" });
  // Nothing runs yet; fx is told when it starts with the first message.
  assert.deepEqual(f.notes("config"), []);
  await f.go("hello");
  assert.deepEqual(f.notes("config").map((c) => c.id + "=" + c.value), ["provider=go-chat", "model=glm-9", "effort=high"]);
  const next = await f.runs.create(f.projectId);
  assert.equal(next.session.connection, "opencode-go");
  assert.equal(next.session.model, "glm-9");
  s.state.ready = false;
  await assert.rejects(f.runs.setModel(f.id, { connection: "opencode-go", model: "glm-9" }), /OpenCode Go is not ready/);
  assert.equal((await f.go("still usable?")).result.word, "ANSWERED");
});

test("before he picks a model, a new run names the one fx used last", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("hello");
  const used = f.store.getSession(f.id)!;
  assert.ok(used.model);
  const next = await f.runs.create(f.projectId);
  assert.deepEqual([next.session.model, next.session.provider, next.session.connection], [used.model, used.provider, undefined]);
});

async function served(t: any, opts: Parameters<typeof fixture>[1] = {}) {
  const f = await fixture(t, opts);
  const server = createHttpServer({ runs: f.runs, store: f.store, staticDir: path.join(f.root, "none"), port: 0 });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const port = (server.address() as { port: number }).port;
  const call = async (url: string, body?: unknown, raw?: string) => {
    const res = await new Promise<{ status: number; text: string }>((done, fail) => {
      const data = raw ?? (body === undefined ? null : JSON.stringify(body));
      const req = http.request({ host: "127.0.0.1", port, path: url, method: data === null ? "GET" : "POST", headers: { host: "127.0.0.1:0", "content-type": "application/json" } }, (r) => {
        let text = "";
        r.on("data", (c) => (text += c));
        r.on("end", () => done({ status: r.statusCode!, text }));
      });
      req.on("error", fail);
      req.end(data ?? undefined);
    });
    return { status: res.status, body: JSON.parse(res.text || "{}"), text: res.text };
  };
  return { ...f, call };
}

test("a whole turn over HTTP", { skip }, async (t) => {
  const s = services();
  const f = await served(t, { connections: s.connections });
  const at = "/api/sessions/" + f.id;
  assert.equal((await f.call("/api/health")).body.ok, true);
  assert.equal((await f.call(at + "/prompt", { text: f.script({ do: [goodEdit] }) })).status, 200);
  await f.until(() => f.of("turn.ended").length, "end");
  const turnId = f.of("result")[0].turnId;
  const page = (await f.call(at)).body;
  assert.ok(page.events.some((e: any) => e.type === "result" && e.data.word === "VERIFIED"));
  assert.equal((await f.call(at + "/changes?turn=" + turnId)).body.files.length, 1);
  assert.ok((await f.call(at + "/diff?turn=all&path=value.js")).body.lines.length);
  assert.equal((await f.call(at + "/undo", { turnId })).body.ok, true);
  assert.equal((await f.call(at + "/answer", { id: "nope", choice: "yes" })).status, 409);
  assert.equal((await f.call(at + "/config", { configId: "mode", value: "plan" })).status, 400);
  assert.equal((await f.call(at + "/model", { connection: "opencode-go", model: "m1" })).status, 200);
  assert.equal((await f.call(at + "/rename", { title: "New name" })).body.title, "New name");
  assert.equal((await f.call(at + "/compact", {})).status, 200);
  assert.equal((await f.call(at + "/open-port", { port: 0 })).status, 400);
  assert.deepEqual((await f.call(at + "/helpers/nobody")).body, { steps: [] });
  for (const gone of ["/permission", "/turns/x/undo"]) assert.equal((await f.call(at + gone, {})).status, 404);
  assert.equal((await f.call("/api/state")).body.sessions.length, 1);
  assert.equal((await f.call(at + "/remove", {})).body.ok, true);
});

test("a key goes in and never comes back", { skip }, async (t) => {
  const s = services();
  const f = await served(t, { connections: s.connections });
  const key = "made-up-for-this-test";
  assert.equal((await f.call("/api/connections")).body.connections[0].id, "opencode-go");
  const saved = await f.call("/api/connections/opencode-go", { key });
  assert.equal(saved.status, 200);
  assert.ok(!saved.text.includes(key));
  const broken = await f.call("/api/connections/opencode-go", undefined, '{"key":"' + key);
  assert.equal(broken.status, 400);
  assert.ok(!broken.text.includes(key));
  assert.equal((await f.call("/api/connections/opencode-go/forget", {})).status, 200);
  assert.deepEqual(s.saved, ["opencode-go:" + key.length, "forgot opencode-go"]);
  assert.ok(!JSON.stringify(f.events).includes(key));
});

test("logs written by the old engine still load, page, search and feed memory", { skip }, async (t) => {
  const f = await served(t);
  const { store } = f;
  for (const [type, data] of [
    ["user.message", { text: "old zebra question", turnId: "turn_old" }],
    ["turn.started", { turnId: "turn_old" }],
    ["permission.request", { requestId: "p1", toolCall: { toolCallId: "x" }, options: [] }],
    ["gate", { turnId: "turn_old", result: { verdict: "VERIFIED", summary: "old proof", edits: [{ path: "a.js" }], checks: [] } }],
    ["snapshot", { snapshotId: "s" }],
    ["turn.ended", { turnId: "turn_old", stopReason: "end_turn" }],
  ] as const) {
    f.runs.events.emit(f.id, type, { ...data });
  }
  const page = (await f.call("/api/sessions/" + f.id)).body;
  assert.ok(page.events.some((e: any) => e.type === "gate"));
  assert.ok(JSON.stringify(searchRuns(store, "zebra")).includes("old zebra question"));
  const next = await f.runs.create(f.projectId);
  assert.ok(next.session.id);
  await f.go("after the old log");
  await f.runs.prompt(next.session.id, "hello");
  await f.until(() => f.events.some((e) => e.sessionId === next.session.id && e.type === "turn.ended"), "new run");
  assert.match(f.notes("session/new").at(-1).system, /old zebra question/);
});
