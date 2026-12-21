import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { createHttpServer } from "../src/server.ts";
import { sha256 } from "../src/util.ts";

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

test("projects API refuses secret workspace roots and stored secret projects are not readable", async () => {
  const { engine, store, server, port } = await boot();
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

    // A secret project injected into state is refused by read routes as well.
    store.addProject(base);
    store.state.projects.push({ id: "prj_secret", path: ssh, name: ".ssh", addedAt: 9 });
    const files = await request(port, "GET", "/api/projects/prj_secret/files", { headers: { host: headers.host } });
    assert.equal(files.status, 404);
    const file = await request(port, "GET", "/api/projects/prj_secret/file?path=id_rsa", { headers: { host: headers.host } });
    assert.equal(file.status, 404);
    const search = await request(port, "GET", "/api/projects/prj_secret/search?q=private", { headers: { host: headers.host } });
    assert.equal(search.status, 404);
  } finally {
    engine.dispose();
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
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
    const log = path.join(repo, "calls.log");
    fs.writeFileSync(
      path.join(repo, "scripts", "lessons.py"),
      "import sys\nprint('recorded:', '|'.join(sys.argv[1:]))\nopen(" + JSON.stringify(log) + ", 'a').write('|'.join(sys.argv[1:]) + '\\n')\n",
    );
    const ok = await request(port, "POST", "/api/lessons", {
      headers,
      body: JSON.stringify({ note: "  check licences first  " }),
    });
    assert.equal(ok.status, 200);
    const body = JSON.parse(ok.text);
    assert.equal(body.ok, true);
    assert.equal(body.output, "recorded: add|check licences first", "helper stdout is returned with the trimmed note");
    assert.equal(fs.readFileSync(log, "utf8"), "add|check licences first\n", "helper really received the add command and trimmed note");
    const capped = await request(port, "POST", "/api/lessons", {
      headers,
      body: JSON.stringify({ note: "x".repeat(700) }),
    });
    assert.equal(capped.status, 200);
    assert.equal(JSON.parse(capped.text).ok, true);
    assert.equal(fs.readFileSync(log, "utf8").trim().split("\n").pop(), "add|" + "x".repeat(600), "note is capped at 600 characters");
  } finally {
    if (prev === undefined) delete process.env.FLEET_IDE_FLEET_REPO;
    else process.env.FLEET_IDE_FLEET_REPO = prev;
    engine.dispose();
    server.close();
  }
});

test("workspace files API lists folders, previews files, and blocks escapes", async () => {
  const { engine, store, server, port } = await boot();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-files-"));
  const folder = path.join(base, "project");
  const outside = path.join(base, "outside");
  fs.mkdirSync(path.join(folder, "src"), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(folder, "README.md"), "# demo\n");
  fs.writeFileSync(path.join(folder, "src", "app.ts"), "export const value = 1;\n");
  fs.writeFileSync(path.join(folder, ".hidden"), "secret");
  fs.mkdirSync(path.join(folder, ".hidden-dir"));
  fs.writeFileSync(path.join(folder, ".hidden-dir", "secret-dir.txt"), "hidden dir");
  fs.writeFileSync(path.join(folder, "bin.dat"), Buffer.from([1, 0, 2, 3]));
  fs.writeFileSync(path.join(folder, "bad-utf8.bin"), Buffer.from([0xff, 0xfe, 0xff]));
  fs.writeFileSync(path.join(folder, "big.txt"), "a".repeat(600 * 1024));
  fs.writeFileSync(path.join(outside, "escape.txt"), "outside");
  fs.symlinkSync(path.join(outside, "escape.txt"), path.join(folder, "link.txt"));
  fs.symlinkSync(outside, path.join(folder, "outdir"));
  fs.symlinkSync(path.join(folder, ".hidden"), path.join(folder, "hidden-link.txt"));
  fs.symlinkSync(path.join(folder, ".hidden-dir"), path.join(folder, "hidden-dir-link"));
  fs.symlinkSync(path.join(folder, "README.md"), path.join(folder, ".link.txt"));
  fs.symlinkSync(path.join(folder, "src"), path.join(folder, ".dirlink"));
  fs.writeFileSync(path.join(folder, "credentials.json"), "{\"token\":\"x\"}");
  fs.writeFileSync(path.join(folder, "id_rsa"), "private key");
  fs.symlinkSync(path.join(folder, "README.md"), path.join(folder, "visible" + ".pem"));
  const p = store.addProject(folder);
  const h = { host: "127.0.0.1:" + port };
  const get = (url: string) => request(port, "GET", url, { headers: h });
  try {
    const root = await get("/api/projects/" + p.id + "/files");
    assert.equal(root.status, 200);
    const rootBody = JSON.parse(root.text);
    assert.equal(rootBody.path, "");
    assert.equal(rootBody.parent, null);
    const rootNames = rootBody.entries.map((e: any) => e.name);
    assert.equal(rootBody.entries[0].name, "src");
    assert.equal(rootBody.entries[0].kind, "dir");
    assert.ok(rootNames.includes("README.md"));
    assert.ok(rootNames.includes("bin.dat"));
    assert.ok(!rootNames.includes(".hidden"));
    assert.ok(!rootNames.includes("link.txt"));
    assert.ok(!rootNames.includes("outdir"));
    assert.ok(!rootNames.includes("hidden-link.txt"));
    assert.ok(!rootNames.includes("hidden-dir-link"));
    assert.ok(!rootNames.includes("credentials.json"), "credential file is not listed");
    assert.ok(!rootNames.includes("id_rsa"), "key file is not listed");
    assert.ok(!rootNames.includes("visible.pem"), "secret-named symlink is not listed");
    assert.equal(rootBody.entries.find((e: any) => e.name === "README.md").kind, "file");
    assert.equal(rootBody.entries.find((e: any) => e.name === "README.md").size, 7);

    const sub = await get("/api/projects/" + p.id + "/files?path=" + encodeURIComponent("src"));
    assert.equal(sub.status, 200);
    assert.equal(JSON.parse(sub.text).parent, "");
    assert.ok(JSON.parse(sub.text).entries.some((e: any) => e.path === "src/app.ts"));

    const file = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent("README.md"));
    assert.equal(file.status, 200);
    assert.equal(JSON.parse(file.text).content, "# demo\n");
    assert.equal(JSON.parse(file.text).binary, false);

    const nested = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent("src/app.ts"));
    assert.equal(nested.status, 200);
    assert.match(JSON.parse(nested.text).content, /value = 1/);

    const binary = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent("bin.dat"));
    assert.equal(binary.status, 200);
    assert.equal(JSON.parse(binary.text).binary, true);
    assert.equal(JSON.parse(binary.text).content, null);

    const badUtf8 = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent("bad-utf8.bin"));
    assert.equal(badUtf8.status, 200);
    assert.equal(JSON.parse(badUtf8.text).binary, true);
    assert.equal(JSON.parse(badUtf8.text).content, null);

    const big = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent("big.txt"));
    assert.equal(big.status, 200);
    assert.equal(JSON.parse(big.text).truncated, true);
    assert.equal(JSON.parse(big.text).binary, false);
    assert.equal(JSON.parse(big.text).content.length, 512 * 1024);

    const dirAsFile = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent("src"));
    assert.equal(dirAsFile.status, 400);

    for (const secret of ["credentials.json", "id_rsa", "visible.pem"]) {
      const res = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent(secret));
      assert.equal(res.status, 400, "secret file " + secret);
    }
    for (const hidden of [
      ".hidden",
      ".hidden-dir",
      ".hidden-dir/secret-dir.txt",
      "hidden-link.txt",
      "hidden-dir-link/secret-dir.txt",
      ".link.txt",
      ".dirlink/app.ts",
      ".nope/../README.md",
    ]) {
      const res = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent(hidden));
      assert.equal(res.status, 400, "hidden file " + hidden);
    }
    for (const hidden of [".hidden-dir", "hidden-dir-link", ".dirlink"]) {
      const res = await get("/api/projects/" + p.id + "/files?path=" + encodeURIComponent(hidden));
      assert.equal(res.status, 400, "hidden dir " + hidden);
    }

    for (const bad of ["../outside/escape.txt", "/etc/passwd", "outdir/escape.txt", "link.txt", "outdir"]) {
      const res = await get("/api/projects/" + p.id + "/files?path=" + encodeURIComponent(bad));
      assert.equal(res.status, 400, "files " + bad);
      const rf = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent(bad));
      assert.equal(rf.status, 400, "file " + bad);
    }

    const missing = await get("/api/projects/prj_nope/files");
    assert.equal(missing.status, 404);
    const missingFile = await get("/api/projects/" + p.id + "/file?path=" + encodeURIComponent("nope.txt"));
    assert.equal(missingFile.status, 404);
  } finally {
    engine.dispose();
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("settings API exposes the vault default, refuses bad paths and stores a valid vault path", async () => {
  const { dir, engine, store, server, port } = await boot();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-settings-api-"));
  const vault = path.join(base, "vault");
  const envVault = path.join(base, "env-vault");
  const ssh = path.join(base, ".ssh");
  fs.mkdirSync(vault);
  fs.mkdirSync(envVault);
  fs.mkdirSync(ssh);
  const previousEnv = process.env.FLEET_IDE_VAULT;
  delete process.env.FLEET_IDE_VAULT;
  const host = "127.0.0.1:" + port;
  const getState = async () => JSON.parse((await request(port, "GET", "/api/state", { headers: { host } })).text);
  const postSettings = (body: unknown) =>
    request(port, "POST", "/api/settings", {
      headers: { host, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const defaultPath = path.join(os.homedir(), "Work", "vault");
  try {
    const initial = await getState();
    assert.equal(initial.settings.defaultVaultPath, defaultPath);
    assert.equal(initial.settings.vaultPath, defaultPath);
    assert.equal(initial.settings.source, "default");

    process.env.FLEET_IDE_VAULT = envVault;
    const fromEnv = await getState();
    assert.equal(fromEnv.settings.vaultPath, envVault);
    assert.equal(fromEnv.settings.source, "env");
    delete process.env.FLEET_IDE_VAULT;

    const invalidBodies: unknown[] = [
      {},
      { vaultPath: 42 },
      { vaultPath: "" },
      { vaultPath: "relative/vault" },
      { vaultPath: ssh },
      { vaultPath: path.join(base, "missing-vault") },
    ];
    for (const body of invalidBodies) {
      const res = await postSettings(body);
      assert.equal(res.status, 400, "refuse " + JSON.stringify(body));
      const parsed = JSON.parse(res.text);
      assert.equal(typeof parsed.error, "string");
      assert.ok(parsed.error.length > 0);
    }
    const unchanged = await getState();
    assert.equal(unchanged.settings.source, "default");
    assert.equal(unchanged.settings.vaultPath, defaultPath);
    assert.equal(store.getVaultPath(), undefined);

    const ok = await postSettings({ vaultPath: vault });
    assert.equal(ok.status, 200);
    assert.deepEqual(JSON.parse(ok.text).settings, { vaultPath: vault, defaultVaultPath: defaultPath, source: "setting" });
    const after = await getState();
    assert.equal(after.settings.vaultPath, vault);
    assert.equal(after.settings.source, "setting");
    assert.equal(store.getVaultPath(), vault);
    store.saveNow();
    const reloaded = new Store(path.join(dir, "data"));
    reloaded.load();
    assert.equal(reloaded.getVaultPath(), vault, "saved vaultPath persists in state.json");
  } finally {
    if (previousEnv === undefined) delete process.env.FLEET_IDE_VAULT;
    else process.env.FLEET_IDE_VAULT = previousEnv;
    engine.dispose();
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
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
test("project search API finds workspace text and validates the query", async () => {
  const { engine, store, server, port } = await boot();
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-search-api-"));
  fs.mkdirSync(path.join(folder, "src"));
  fs.writeFileSync(path.join(folder, "src", "app.ts"), "const needle = 42;\n");
  fs.writeFileSync(path.join(folder, "README.md"), "Nothing here\n");
  store.addProject(folder);
  const p = store.listProjects()[0];
  const h = { host: "127.0.0.1:" + port };
  try {
    const res = await request(port, "GET", "/api/projects/" + p.id + "/search?q=needle", { headers: h });
    assert.equal(res.status, 200);
    const body = JSON.parse(res.text);
    assert.equal(body.results.length, 1);
    assert.equal(body.results[0].path, "src/app.ts");
    assert.equal(body.results[0].line, 1);
    const empty = await request(port, "GET", "/api/projects/" + p.id + "/search?q=", { headers: h });
    assert.equal(empty.status, 200);
    assert.deepEqual(JSON.parse(empty.text).results, []);
    const long = await request(port, "GET", "/api/projects/" + p.id + "/search?q=" + "a".repeat(201), { headers: h });
    assert.equal(long.status, 400);
    const missing = await request(port, "GET", "/api/projects/prj_nope/search?q=x", { headers: h });
    assert.equal(missing.status, 404);
  } finally {
    engine.dispose();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("snapshot API lists and restores snapshots with path confinement", async () => {
  const { engine, store, server, port } = await boot();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-snap-api-"));
  const folder = path.join(base, "project");
  const outside = path.join(base, "outside");
  fs.mkdirSync(folder);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "escape.txt"), "keep");
  fs.writeFileSync(path.join(folder, "a.txt"), "new\n");
  const p = store.addProject(folder);
  store.addSession({ id: "ses_snap", projectId: p.id, fxSessionId: null, title: "Snap", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  store.saveSnapshot({ id: "snap_1", sessionId: "ses_snap", path: "a.txt", existed: true, beforeBase64: Buffer.from("old\n").toString("base64"), size: 4, at: 10 });
  store.saveSnapshot({ id: "snap_escape", sessionId: "ses_snap", path: "../outside/escape.txt", existed: true, beforeBase64: Buffer.from("owned").toString("base64"), size: 5, at: 11 });
  fs.mkdirSync(path.join(folder, "sub"));
  store.saveSnapshot({ id: "snap_dir", sessionId: "ses_snap", path: "sub", existed: false, beforeBase64: null, size: 0, at: 12 });
  const h = { host: "127.0.0.1:" + port, "content-type": "application/json" };
  try {
    const list = await request(port, "GET", "/api/sessions/ses_snap/snapshots", { headers: { host: h.host } });
    assert.equal(list.status, 200);
    const body = JSON.parse(list.text);
    assert.equal(body.snapshots.length, 3);
    assert.equal(body.snapshots[0].path, "a.txt");
    assert.equal(body.snapshots[0].before, undefined);
    assert.equal(body.snapshots[0].size, 4);
    const restored = await request(port, "POST", "/api/sessions/ses_snap/snapshots/snap_1/restore", { headers: h, body: "{}" });
    assert.equal(restored.status, 200);
    assert.equal(fs.readFileSync(path.join(folder, "a.txt"), "utf8"), "old\n");
    assert.equal(fs.readFileSync(path.join(outside, "escape.txt"), "utf8"), "keep");
    const escaped = await request(port, "POST", "/api/sessions/ses_snap/snapshots/snap_escape/restore", { headers: h, body: "{}" });
    assert.equal(escaped.status, 400);
    assert.equal(fs.readFileSync(path.join(outside, "escape.txt"), "utf8"), "keep");
    const dirRestore = await request(port, "POST", "/api/sessions/ses_snap/snapshots/snap_dir/restore", { headers: h, body: "{}" });
    assert.equal(dirRestore.status, 400);
    assert.equal(fs.statSync(path.join(folder, "sub")).isDirectory(), true);
    const missing = await request(port, "POST", "/api/sessions/ses_snap/snapshots/nope/restore", { headers: h, body: "{}" });
    assert.equal(missing.status, 404);
    const bad = await request(port, "POST", "/api/sessions/ses_snap/snapshots/..%2Fx/restore", { headers: h, body: "{}" });
    assert.ok(bad.status === 404 || bad.status === 400);
  } finally {
    engine.dispose();
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("turn undo API restores a turn and rejects unknown turns", async () => {
  const { engine, store, server, port } = await boot();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-undo-api-"));
  const folder = path.join(base, "project");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "a.txt"), "new\n");
  const st = fs.statSync(path.join(folder, "a.txt"));
  const p = store.addProject(folder);
  store.addSession({ id: "ses_undo", projectId: p.id, fxSessionId: null, title: "Undo", createdAt: 1, updatedAt: 2, status: "idle", turns: 1 });
  store.saveTurnUndo({
    id: "turn_undo_1",
    sessionId: "ses_undo",
    turnId: "turn_undo_1",
    at: 10,
    files: [{
      path: "a.txt",
      existedBefore: true,
      beforeBase64: Buffer.from("old\n").toString("base64"),
      size: 4,
      afterExisted: true,
      afterHash: sha256(Buffer.from("new\n")),
      afterSize: st.size,
      afterMtimeMs: st.mtimeMs,
      mode: 0o644,
    }],
    notRestorable: [],
  });
  const h = { host: "127.0.0.1:" + port, "content-type": "application/json" };
  try {
    const res = await request(port, "POST", "/api/sessions/ses_undo/turns/turn_undo_1/undo", { headers: h, body: "{}" });
    assert.equal(res.status, 200);
    const body = JSON.parse(res.text);
    assert.equal(body.status, "undone");
    assert.deepEqual(body.restored, ["a.txt"]);
    assert.equal(fs.readFileSync(path.join(folder, "a.txt"), "utf8"), "old\n");
    const missing = await request(port, "POST", "/api/sessions/ses_undo/turns/nope/undo", { headers: h, body: "{}" });
    assert.equal(missing.status, 404);
    const bad = await request(port, "POST", "/api/sessions/ses_undo/turns/..%2Fx/undo", { headers: h, body: "{}" });
    assert.ok(bad.status === 400 || bad.status === 404);
  } finally {
    engine.dispose();
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("prompt image validation rejects bad payloads with 400", async () => {
  const { engine, store, server, port } = await boot();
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
    engine.dispose();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test("static serving refuses symlinks escaping the web root but allows internal ones", async () => {
  const { engine, server, port, dir } = await boot();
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
    engine.dispose();
    server.close();
  }
});

test("lookalike json content types and hidden folder listings are rejected", async () => {
  const { engine, server, port } = await boot();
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
    engine.dispose();
    server.close();
  }
});


test("a missing FLEET_IDE_WEB directory serves setup HTML at the root", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-nobuild-missing-"));
  const missingWeb = path.join(dir, "web-dist-absent");
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: path.join(dir, "missing-fx") });
  const server = createHttpServer({ engine, store, staticDir: missingWeb, port: 1 });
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
    engine.dispose();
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
  const engine = new Engine({ store, fxPath: path.join(dir, "missing-fx") });
  const server = createHttpServer({ engine, store, staticDir: web, port: 1 });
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
    engine.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("run search API finds matches across sessions, bounds results and validates input", async () => {
  const { engine, store, server, port } = await boot();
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
    engine.dispose();
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
