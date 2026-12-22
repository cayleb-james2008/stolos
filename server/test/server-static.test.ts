import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Runs } from "../src/run/runs.ts";
import { createHttpServer } from "../src/server.ts";
import { keepPictures } from "../src/run/pictures.ts";
import { request, boot } from "./server-kit.ts";

test("static files are served with confinement and unknown APIs 404", async () => {
  const { runs, server, port } = await boot();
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
    runs.dispose();
    server.close();
  }
});
test("prompt image validation rejects bad payloads with 400", async () => {
  const { runs, store, server, port } = await boot();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-img-api-"));
  const p = store.addProject(folder);
  store.addSession({ id: "ses_img", projectId: p.id, fxSessionId: null, title: "Img", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  const headers = { host: "127.0.0.1:" + port, "content-type": "application/json" };
  try {
    const badType = await request(port, "POST", "/api/sessions/ses_img/prompt", { headers, body: JSON.stringify({ text: "hi", images: [{ mimeType: "text/plain", data: "abc" }] }) });
    assert.equal(badType.status, 400);
    const badData = await request(port, "POST", "/api/sessions/ses_img/prompt", { headers, body: JSON.stringify({ text: "hi", images: [{ mimeType: "image/png", data: "!!!" }] }) });
    assert.equal(badData.status, 400);
    const noText = await request(port, "POST", "/api/sessions/ses_img/prompt", { headers, body: JSON.stringify({ text: "  ", images: [] }) });
    assert.equal(noText.status, 400);
    const tooMany = await request(port, "POST", "/api/sessions/ses_img/prompt", {
      headers,
      body: JSON.stringify({ text: "hi", images: Array.from({ length: 5 }, () => ({ mimeType: "image/png", data: "aGVsbG8=" })) }),
    });
    assert.equal(tooMany.status, 400);
  } finally {
    runs.dispose();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("a picture a tool sent is served by its name, and nothing else", async () => {
  const { runs, store, server, port } = await boot();
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-pic-api-"));
  const p = store.addProject(folder);
  store.addSession({ id: "ses_pic", projectId: p.id, fxSessionId: null, title: "Pic", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  keepPictures(store.dir, "ses_pic", [{ type: "image", mimeType: "image/png", data: PNG.toString("base64") }]);
  const h = { host: "127.0.0.1:" + port };
  try {
    const pic = await request(port, "GET", "/api/sessions/ses_pic/pictures/000001.png", { headers: h });
    assert.equal(pic.status, 200);
    assert.equal(pic.headers["content-type"], "image/png");
    assert.equal(pic.headers["x-content-type-options"], "nosniff");
    const missing = await request(port, "GET", "/api/sessions/ses_pic/pictures/000002.png", { headers: h });
    assert.equal(missing.status, 404);
    const bad = await request(port, "GET", "/api/sessions/ses_pic/pictures/..%2f..%2fstate.json", { headers: h });
    assert.equal(bad.status, 404);
  } finally {
    runs.dispose();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("static serving refuses symlinks escaping the web root but allows internal ones", async () => {
  const { runs, server, port, dir } = await boot();
  try {
    const web = path.join(dir, "web");
    const outside = path.join(dir, "outside");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "secret.txt"), "outside the web root");
    fs.symlinkSync(outside, path.join(web, "link-out"));
    fs.symlinkSync(path.join(web, "app.js"), path.join(web, "alias.js"));
    const h = { host: "127.0.0.1:" + port };
    const escaped = await request(port, "GET", "/link-out/secret.txt", { headers: h });
    assert.equal(escaped.status, 403);
    const alias = await request(port, "GET", "/alias.js", { headers: h });
    assert.equal(alias.status, 200);
    assert.match(alias.text, /console\.log/);
  } finally {
    runs.dispose();
    server.close();
  }
});

test("lookalike json content types and hidden folder listings are rejected", async () => {
  const { runs, server, port } = await boot();
  try {
    const h = { host: "127.0.0.1:" + port };
    const jsonx = await request(port, "POST", "/api/projects", {
      headers: { ...h, "content-type": "application/jsonx" },
      body: JSON.stringify({ path: "/tmp" }),
    });
    assert.equal(jsonx.status, 415);
    const hidden = await request(port, "GET", "/api/fs/list?path=" + encodeURIComponent("~/.fleet-ide-hidden-probe"), { headers: h });
    assert.equal(hidden.status, 400);
  } finally {
    runs.dispose();
    server.close();
  }
});


test("a missing FLEET_IDE_WEB directory serves setup HTML at the root", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-nobuild-missing-"));
  const missingWeb = path.join(dir, "web-dist-absent");
  const store = new Store(path.join(dir, "data"));
  store.load();
  const runs = new Runs({ store, fxPath: path.join(dir, "missing-fx") });
  const server = createHttpServer({ runs, store, staticDir: missingWeb, port: 1 });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const h = { host: "127.0.0.1:" + port };
    const root = await request(port, "GET", "/", { headers: h });
    assert.equal(root.status, 200);
    assert.match(root.headers["content-type"] || "", /text\/html/);
    assert.match(root.text, /web screen is not built yet/);

    const asset = await request(port, "GET", "/assets/app-abc123.js", { headers: h });
    assert.equal(asset.status, 404);
  } finally {
    runs.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing web build serves build instructions at the root instead of a JSON 404", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-nobuild-"));
  const web = path.join(dir, "web");
  fs.mkdirSync(web);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const runs = new Runs({ store, fxPath: path.join(dir, "missing-fx") });
  const server = createHttpServer({ runs, store, staticDir: web, port: 1 });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const root = await request(port, "GET", "/", { headers: { host: "127.0.0.1:" + port } });
    assert.equal(root.status, 200);
    assert.match(root.headers["content-type"] || "", /text\/html/);
    assert.match(root.text, /npm run build/);

    const asset = await request(port, "GET", "/assets/app-abc123.js", { headers: { host: "127.0.0.1:" + port } });
    assert.equal(asset.status, 404);

    const api = await request(port, "GET", "/api/nope", { headers: { host: "127.0.0.1:" + port } });
    assert.equal(api.status, 404);
  } finally {
    runs.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("run search API finds matches across sessions, bounds results and validates input", async () => {
  const { runs, store, server, port } = await boot();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-run-search-"));
  const p = store.addProject(folder);
  store.addSession({ id: "ses_old", projectId: p.id, fxSessionId: null, title: "Older run", createdAt: 1, updatedAt: 10, status: "idle", turns: 1 });
  store.addSession({ id: "ses_new", projectId: p.id, fxSessionId: null, title: "Newer needle run", createdAt: 2, updatedAt: 20, status: "idle", turns: 1 });
  store.appendEvent({ seq: 1, at: 1, sessionId: "ses_old", type: "user.message", data: { text: "old needle request" } });
  store.appendEvent({ seq: 1, at: 2, sessionId: "ses_new", type: "tool.update", data: { tool: { toolCallId: "t1", title: "Run", rawInput: { command: "node needle.mjs" }, rawOutput: { stdout: "needle ok" } } } });
  const h = { host: "127.0.0.1:" + port };
  try {
    const res = await request(port, "GET", "/api/search/runs?q=NEEDLE", { headers: h });
    assert.equal(res.status, 200);
    const body = JSON.parse(res.text);
    assert.equal(body.query, "NEEDLE");
    assert.equal(body.truncated, false);
    assert.equal(body.results[0].sessionId, "ses_new");
    assert.equal(body.results[0].kind, "Run");
    assert.ok(body.results.some((r: any) => r.sessionId === "ses_new" && r.kind === "Tool" && r.snippet.includes("needle ok")));
    assert.ok(body.results.some((r: any) => r.sessionId === "ses_old" && r.kind === "You"));

    const limited = await request(port, "GET", "/api/search/runs?q=needle&limit=1", { headers: h });
    assert.equal(limited.status, 200);
    assert.equal(JSON.parse(limited.text).results.length, 1);
    assert.equal(JSON.parse(limited.text).truncated, true);

    const empty = await request(port, "GET", "/api/search/runs?q=", { headers: h });
    assert.equal(empty.status, 200);
    assert.deepEqual(JSON.parse(empty.text).results, []);

    const long = await request(port, "GET", "/api/search/runs?q=" + "x".repeat(201), { headers: h });
    assert.equal(long.status, 400);
    for (const bad of ["0", "101", "abc"]) {
      const invalid = await request(port, "GET", "/api/search/runs?q=needle&limit=" + bad, { headers: h });
      assert.equal(invalid.status, 400);
    }
    const wrongHost = await request(port, "GET", "/api/search/runs?q=needle", { headers: { host: "evil.example:" + port } });
    assert.equal(wrongHost.status, 403);
  } finally {
    runs.dispose();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
