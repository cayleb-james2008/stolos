import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { request, boot } from "./server-kit.ts";

test("loopback host, origin and content-type guards", async () => {
  const { runs, server, port } = await boot();
  const small = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-small-"));
  try {
    const ok = await request(port, "GET", "/api/health", { headers: { host: "127.0.0.1:" + port } });
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.text).ok, true);

    const state = await request(port, "GET", "/api/state", { headers: { host: "127.0.0.1:" + port } });
    assert.equal(state.status, 200);
    const stateBody = JSON.parse(state.text);
    assert.equal(stateBody.home, os.homedir());
    assert.notEqual(port, 4780, "test uses a non-default daemon port");
    assert.deepEqual(stateBody.server, { host: "127.0.0.1", port });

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
      body: JSON.stringify({ path: small }),
    });
    assert.equal(sameOrigin.status, 201);
    const projectId = JSON.parse(sameOrigin.text).project.id;

    const removeNoType = await request(port, "POST", "/api/projects/" + projectId + "/remove", {
      headers: { host: "127.0.0.1:" + port },
    });
    assert.equal(removeNoType.status, 415);
  } finally {
    runs.dispose();
    server.close();
    fs.rmSync(small, { recursive: true, force: true });
  }
});

test("adding a project takes its first snapshot, removing it frees the space, and a folder with too many files is refused", async () => {
  const { runs, store, server, port, dir } = await boot();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-add-"));
  for (let i = 0; i < 4; i++) fs.writeFileSync(path.join(base, i + ".txt"), "x");
  const post = (to: string, body: unknown) => request(port, "POST", to, { headers: { host: "127.0.0.1:" + port, "content-type": "application/json" }, body: JSON.stringify(body) });
  const shadow = path.join(dir, "data", "shadow");
  const shadows = () => fs.readdirSync(shadow).filter((name) => fs.existsSync(path.join(shadow, name, "index")));
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i++) await new Promise((next) => setTimeout(next, 20));
    assert.ok(done());
  };
  try {
    runs.snapshots.limits.names = 3;
    const refused = await post("/api/projects", { path: base });
    assert.deepEqual([refused.status, store.listProjects().length], [400, 0]);
    assert.match(JSON.parse(refused.text).error, /too many of them/);
    runs.snapshots.limits.names = 100;
    const added = await post("/api/projects", { path: base });
    assert.equal(added.status, 201);
    await until(() => shadows().length === 1);
    assert.equal((await post("/api/projects/" + JSON.parse(added.text).project.id + "/remove", {})).status, 200);
    await until(() => shadows().length === 0);
  } finally {
    runs.dispose();
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("projects API refuses secret workspace roots and stored secret projects are not readable", async () => {
  const { runs, store, server, port } = await boot();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-secret-api-"));
  const ssh = path.join(base, ".ssh");
  fs.mkdirSync(ssh);
  fs.writeFileSync(path.join(ssh, "id_rsa"), "private");
  const link = path.join(base, "linked");
  fs.symlinkSync(ssh, link);
  const envLocal = path.join(base, ".env.local");
  fs.mkdirSync(envLocal);
  const headers = { host: "127.0.0.1:" + port, "content-type": "application/json" };
  try {
    for (const folder of [ssh, path.join(ssh, "sub"), link, envLocal]) {
      if (folder === path.join(ssh, "sub")) fs.mkdirSync(folder, { recursive: true });
      const res = await request(port, "POST", "/api/projects", { headers, body: JSON.stringify({ path: folder }) });
      assert.equal(res.status, 400, "POST projects refuses " + folder);
      assert.match(JSON.parse(res.text).error, /secret folders/i);
    }
    assert.equal(store.listProjects().length, 0);
  } finally {
    runs.dispose();
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("fs browser stays inside the home folder", async () => {
  const { runs, server, port } = await boot();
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
    runs.dispose();
    server.close();
  }
});

test("removing a workspace through the API removes its runs and logs, and runs can be renamed", async () => {
  const { runs, store, server, port } = await boot();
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
    runs.dispose();
    server.close();
  }
});

test("a line kept for every agent goes through Fleet and is marked in its run", async () => {
  const { runs, store, server, port } = await boot();
  const prev = process.env.FLEET_IDE_FLEET_REPO;
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-repo-"));
  const log = path.join(repo, "calls.log");
  fs.mkdirSync(path.join(repo, "scripts"));
  fs.writeFileSync(path.join(repo, "scripts", "lessons.py"), "import sys\nopen(" + JSON.stringify(log) + ", 'a').write('|'.join(sys.argv[1:]) + '\\n')\n");
  process.env.FLEET_IDE_FLEET_REPO = repo;
  try {
    const p = store.addProject(repo);
    store.addSession({ id: "ses_k", projectId: p.id, fxSessionId: null, title: "Old", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
    const post = (id: string, body: string) => request(port, "POST", "/api/sessions/" + id + "/keep", { headers: { host: "127.0.0.1:" + port, "content-type": "application/json" }, body });
    for (const body of ["null", "{bad", "{}", JSON.stringify({ note: "  " }), JSON.stringify({ note: "x".repeat(700) })]) {
      assert.equal((await post("ses_k", body)).status, 400, "body " + body.slice(0, 40));
    }
    assert.equal((await post("ses_none", JSON.stringify({ note: "a" }))).status, 404);
    assert.equal((await post("ses_k", JSON.stringify({ note: "  check licences first  " }))).status, 200);
    assert.equal(fs.readFileSync(log, "utf8"), "add|check licences first\n");
    const marked = store.readCompactedEvents("ses_k").filter((e) => e.type === "noted").map((e) => e.data);
    assert.deepEqual(marked, [{ text: "  check licences first  ", kept: true }]);
  } finally {
    if (prev === undefined) delete process.env.FLEET_IDE_FLEET_REPO;
    else process.env.FLEET_IDE_FLEET_REPO = prev;
    fs.rmSync(repo, { recursive: true, force: true });
    runs.dispose();
    server.close();
  }
});
