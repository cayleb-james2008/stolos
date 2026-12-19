import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { createHttpServer } from "../src/server.ts";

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

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-http-"));
  const web = path.join(dir, "web");
  fs.mkdirSync(web);
  fs.writeFileSync(path.join(web, "index.html"), "<!doctype html><title>Fleet IDE</title><div id=root>root</div>");
  fs.writeFileSync(path.join(web, "app.js"), "console.log(1)");
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: path.join(dir, "missing-fx") });
  const server = createHttpServer({ engine, store, staticDir: web, port: 1 });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return { dir, engine, store, server, port };
}

test("loopback host, origin and content-type guards", async () => {
  const { engine, server, port } = await boot();
  try {
    const ok = await request(port, "GET", "/api/health", { headers: { host: "127.0.0.1:" + port } });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.text).ok, true);

    const state = await request(port, "GET", "/api/state", { headers: { host: "127.0.0.1:" + port } });
    assert.equal(state.status, 200);
    assert.equal(JSON.parse(state.text).home, os.homedir());

    const badHost = await request(port, "GET", "/api/health", { headers: { host: "evil.example:" + port } });
    assert.equal(badHost.status, 403);

    const badOrigin = await request(port, "POST", "/api/projects", {
      headers: { host: "127.0.0.1:" + port, origin: "http://evil.example", "content-type": "application/json" },
      body: JSON.stringify({ path: "/tmp" }),
    });
    assert.equal(badOrigin.status, 403);

    const crossSite = await request(port, "POST", "/api/projects", {
      headers: { host: "127.0.0.1:" + port, "sec-fetch-site": "cross-site", "content-type": "application/json" },
      body: JSON.stringify({ path: "/tmp" }),
    });
    assert.equal(crossSite.status, 403);

    const wrongType = await request(port, "POST", "/api/projects", {
      headers: { host: "127.0.0.1:" + port, "content-type": "text/plain" },
      body: "x",
    });
    assert.equal(wrongType.status, 415);

    const sameOrigin = await request(port, "POST", "/api/projects", {
      headers: { host: "127.0.0.1:" + port, origin: "http://127.0.0.1:" + port, "content-type": "application/json" },
      body: JSON.stringify({ path: "/tmp" }),
    });
    assert.equal(sameOrigin.status, 201);
    const projectId = JSON.parse(sameOrigin.text).project.id;

    const removeNoType = await request(port, "POST", "/api/projects/" + projectId + "/remove", {
      headers: { host: "127.0.0.1:" + port },
    });
    assert.equal(removeNoType.status, 415);
  } finally {
    engine.dispose();
    server.close();
  }
});

test("fs browser stays inside the home folder", async () => {
  const { engine, server, port } = await boot();
  try {
    const h = { host: "127.0.0.1:" + port };
    const outside = await request(port, "GET", "/api/fs/list?path=" + encodeURIComponent("/etc"), { headers: h });
    assert.equal(outside.status, 400);
    const home = await request(port, "GET", "/api/fs/list?path=" + encodeURIComponent("~"), { headers: h });
    assert.equal(home.status, 200);
    const body = JSON.parse(home.text);
    assert.equal(body.parent, null);
    assert.ok(Array.isArray(body.dirs));
  } finally {
    engine.dispose();
    server.close();
  }
});

test("removing a workspace through the API removes its runs and logs, and runs can be renamed", async () => {
  const { engine, store, server, port } = await boot();
  try {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-proj-"));
    const p = store.addProject(folder);
    store.addSession({ id: "ses_rm", projectId: p.id, fxSessionId: null, title: "Old", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
    store.appendEvent({ seq: 1, at: 1, sessionId: "ses_rm", type: "notice", data: {} });
    const headers = { host: "127.0.0.1:" + port, "content-type": "application/json" };
    const renamed = await request(port, "POST", "/api/sessions/ses_rm/rename", { headers, body: JSON.stringify({ title: "New name" }) });
    assert.equal(renamed.status, 200);
    assert.equal(JSON.parse(renamed.text).title, "New name");
    assert.equal(store.getSession("ses_rm")?.title, "New name");
    const res = await request(port, "POST", "/api/projects/" + p.id + "/remove", { headers, body: "{}" });
    assert.equal(res.status, 200);
    assert.equal(store.getProject(p.id), undefined);
    assert.equal(store.getSession("ses_rm"), undefined);
    assert.equal(fs.existsSync(store.sessionLogPath("ses_rm")), false);
  } finally {
    engine.dispose();
    server.close();
  }
});

test("global lesson recording validates input and calls the Fleet helper", async () => {
  const { engine, server, port } = await boot();
  const prev = process.env.FLEET_IDE_FLEET_REPO;
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-repo-"));
  fs.mkdirSync(path.join(repo, "scripts"));
  fs.writeFileSync(path.join(repo, "scripts", "lessons.py"), "import sys\nprint('recorded', sys.argv[1:])\n");
  process.env.FLEET_IDE_FLEET_REPO = repo;
  try {
    const headers = { host: "127.0.0.1:" + port, "content-type": "application/json" };
    const bad = await request(port, "POST", "/api/lessons", { headers, body: JSON.stringify({ note: "  " }) });
    assert.equal(bad.status, 400);
    for (const body of ["null", "[]", "\"text\"", "{bad"]) {
      const malformed = await request(port, "POST", "/api/lessons", { headers, body });
      assert.equal(malformed.status, 400, "body " + body);
    }
    const ok = await request(port, "POST", "/api/lessons", { headers, body: JSON.stringify({ note: "check licences first" }) });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.text).ok, true);
  } finally {
    if (prev === undefined) delete process.env.FLEET_IDE_FLEET_REPO;
    else process.env.FLEET_IDE_FLEET_REPO = prev;
    engine.dispose();
    server.close();
  }
});

test("static files are served with confinement and unknown APIs 404", async () => {
  const { engine, server, port } = await boot();
  try {
    const h = { host: "127.0.0.1:" + port };
    const index = await request(port, "GET", "/", { headers: h });
    assert.equal(index.status, 200);
    assert.match(index.text, /Fleet IDE/);
    assert.match(String(index.headers["content-security-policy"] || ""), /default-src 'self'/);
    const traversal = await request(port, "GET", "/..%2f..%2fetc%2fpasswd", { headers: h });
    assert.ok(traversal.status === 404 || traversal.status === 403);
    const missing = await request(port, "GET", "/api/nope", { headers: h });
    assert.equal(missing.status, 404);
    const malformed = await request(port, "GET", "/%E0%A4%A", { headers: h });
    assert.equal(malformed.status, 400);
  } finally {
    engine.dispose();
    server.close();
  }
});
