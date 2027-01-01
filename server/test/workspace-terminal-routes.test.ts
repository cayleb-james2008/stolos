// Proves read-only workspace containment, secret masking, git status, and boxed terminal execution + exact-PID stop.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { boxStatus } from "../src/box.ts";
import { boot, request } from "./server-kit.ts";

const jsonHeaders = (port: number) => ({ host: `127.0.0.1:${port}`, "content-type": "application/json" });
const getHeaders = (port: number) => ({ host: `127.0.0.1:${port}` });

async function setupSession(gitRepo = false) {
  const ctx = await boot();
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-ws-"));
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-outside-"));
  fs.writeFileSync(path.join(outside, "escape.txt"), "OUTSIDE_SECRET_DATA");
  fs.mkdirSync(path.join(project, "src"), { recursive: true });
  fs.mkdirSync(path.join(project, "secrets"), { recursive: true });
  fs.writeFileSync(path.join(project, "src", "hello.ts"), "export const answer = 42;\n");
  fs.writeFileSync(path.join(project, ".env"), "API_KEY=super-secret-value\n");
  fs.writeFileSync(path.join(project, ".env.local"), "TOKEN=another-secret\n");
  fs.writeFileSync(path.join(project, "id_rsa"), "PRIVATE KEY CONTENT\n");
  fs.writeFileSync(path.join(project, "secrets", "token.txt"), "HIDDEN_TOKEN\n");
  fs.writeFileSync(path.join(project, "bin.dat"), Buffer.from([0, 1, 2, 3, 255]));
  fs.symlinkSync(path.join(outside, "escape.txt"), path.join(project, "link-escape.txt"));
  fs.symlinkSync(path.join(project, ".env"), path.join(project, "alias.txt"));
  if (gitRepo) {
    const git = (...args: string[]) => execFileSync("git", args, { cwd: project, stdio: "ignore" });
    git("init", "-q", "-b", "main");
    git("add", "src/hello.ts");
    git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-qm", "init");
    fs.writeFileSync(path.join(project, "src", "hello.ts"), "export const answer = 99;\n");
  }
  const addRes = await request(ctx.port, "POST", "/api/projects", { headers: jsonHeaders(ctx.port), body: JSON.stringify({ path: project }) });
  const projectId = JSON.parse(addRes.text).project.id as string;
  const sesRes = await request(ctx.port, "POST", "/api/sessions", { headers: jsonHeaders(ctx.port), body: JSON.stringify({ projectId }) });
  const sessionId = JSON.parse(sesRes.text).session.id as string;
  return {
    ...ctx, project, outside, sessionId,
    cleanup: () => {
      void ctx.runs.dispose();
      ctx.server.close();
      for (const dir of [project, outside, ctx.dir]) fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("workspace routes enforce read-only access, block path traversal, and mask secret files", async () => {
  const ctx = await setupSession(true);
  try {
    const base = `/api/sessions/${ctx.sessionId}`;
    const tree = await request(ctx.port, "GET", `${base}/files/tree`, { headers: getHeaders(ctx.port) });
    assert.equal(tree.status, 200);
    const rootBody = JSON.parse(tree.text);
    const byName = new Map<string, any>(rootBody.entries.map((e: any) => [e.name, e]));
    assert.equal(byName.get("src")?.kind, "dir");
    assert.equal(byName.get("src")?.masked, false);
    assert.equal(byName.get(".env")?.masked, true);
    assert.equal(byName.get(".env.local")?.masked, true);
    assert.equal(byName.get("id_rsa")?.masked, true);
    assert.equal(byName.get("secrets")?.masked, true);
    assert.equal(byName.get("alias.txt")?.masked, true, "symlink to .env is masked");
    assert.equal(byName.has("link-escape.txt"), false, "symlink outside workspace is excluded");

    const secretDir = await request(ctx.port, "GET", `${base}/files/tree?dir=secrets`, { headers: getHeaders(ctx.port) });
    assert.equal(secretDir.status, 200);
    assert.deepEqual(JSON.parse(secretDir.text).entries, []);
    assert.equal(JSON.parse(secretDir.text).masked, true);

    for (const secretPath of [".env", ".env.local", "id_rsa", "secrets/token.txt", "alias.txt"]) {
      const res = await request(ctx.port, "GET", `${base}/files/read?path=${encodeURIComponent(secretPath)}`, { headers: getHeaders(ctx.port) });
      assert.equal(res.status, 200);
      const body = JSON.parse(res.text);
      assert.equal(body.masked, true, `expected ${secretPath} masked`);
      assert.equal(body.content, null);
      assert.doesNotMatch(res.text, /super-secret|another-secret|PRIVATE KEY|HIDDEN_TOKEN/);
    }

    for (const escape of ["../escape.txt", "../../etc/passwd", "link-escape.txt", "src/../../etc/passwd"]) {
      const res = await request(ctx.port, "GET", `${base}/files/read?path=${encodeURIComponent(escape)}`, { headers: getHeaders(ctx.port) });
      assert.equal(res.status, 403, `expected traversal blocked for ${escape}`);
      assert.doesNotMatch(res.text, /OUTSIDE_SECRET_DATA/);
    }
    const treeEscape = await request(ctx.port, "GET", `${base}/files/tree?dir=${encodeURIComponent("..")}`, { headers: getHeaders(ctx.port) });
    assert.equal(treeEscape.status, 403);

    const readOk = await request(ctx.port, "GET", `${base}/files/read?path=src/hello.ts`, { headers: getHeaders(ctx.port) });
    assert.equal(readOk.status, 200);
    assert.equal(JSON.parse(readOk.text).content, "export const answer = 99;\n");

    const readBin = await request(ctx.port, "GET", `${base}/files/read?path=bin.dat`, { headers: getHeaders(ctx.port) });
    assert.equal(JSON.parse(readBin.text).binary, true);
    assert.equal(JSON.parse(readBin.text).content, null);

    const writeBlocked = await request(ctx.port, "POST", `${base}/files/read`, { headers: jsonHeaders(ctx.port), body: "{}" });
    assert.equal(writeBlocked.status, 405);

    const git = await request(ctx.port, "GET", `${base}/git/status`, { headers: getHeaders(ctx.port) });
    assert.equal(git.status, 200);
    const gitBody = JSON.parse(git.text);
    assert.equal(gitBody.isRepo, true);
    assert.equal(gitBody.branch, "main");
    assert.ok(gitBody.files.some((f: any) => f.path === "src/hello.ts" && f.status === "modified"));
    assert.ok(gitBody.files.some((f: any) => f.path === ".env" && f.masked === true));
  } finally {
    ctx.cleanup();
  }
});

test("a changed file shows what changed in it, by the last commit, and a secret one shows nothing", async () => {
  const ctx = await setupSession(true);
  try {
    const diff = async (file: string) => {
      const res = await request(ctx.port, "GET", `/api/sessions/${ctx.sessionId}/git/diff?path=${encodeURIComponent(file)}`, { headers: getHeaders(ctx.port) });
      return { status: res.status, text: res.text, body: JSON.parse(res.text) };
    };
    const shown = (body: any) => body.lines.map((l: any) => l.t + " " + l.text);
    const changed = await diff("src/hello.ts");
    assert.equal(changed.status, 200);
    assert.deepEqual(shown(changed.body), ["hunk line 1", "del export const answer = 42;", "add export const answer = 99;"]);
    fs.writeFileSync(path.join(ctx.project, "new.txt"), "one\ntwo\n");
    assert.deepEqual(shown((await diff("new.txt")).body).slice(1), ["add one", "add two"]);
    fs.rmSync(path.join(ctx.project, "src", "hello.ts"));
    assert.deepEqual(shown((await diff("src/hello.ts")).body).slice(1), ["del export const answer = 42;"]);
    assert.match(shown((await diff("bin.dat")).body)[0], /not text/);
    for (const secret of [".env", "secrets/token.txt", "alias.txt"]) {
      const res = await diff(secret);
      assert.doesNotMatch(res.text, /super-secret|HIDDEN_TOKEN/);
      assert.match(shown(res.body)[0], /Hidden to protect/);
    }
    for (const escape of ["../escape.txt", "link-escape.txt"]) {
      const res = await diff(escape);
      assert.equal(res.status, 403);
      assert.doesNotMatch(res.text, /OUTSIDE_SECRET_DATA/);
    }
    // What a project asks git to run for a diff is not run on his computer.
    const ran = path.join(ctx.outside, "ran");
    execFileSync("git", ["config", "diff.external", "touch " + ran], { cwd: ctx.project });
    execFileSync("git", ["config", "filter.evil.clean", "touch " + ran], { cwd: ctx.project });
    fs.writeFileSync(path.join(ctx.project, ".gitattributes"), "* filter=evil diff=evil\n");
    await diff("new.txt");
    assert.equal(fs.existsSync(ran), false, "a command from the project's git settings ran");
  } finally {
    ctx.cleanup();
  }
});
test("a project that is a folder inside a repository shows its own files under their own names", async () => {
  const ctx = await setupSession();
  try {
    const repo = ctx.project + "-repo";
    execFileSync("git", ["init", "-q", "-b", "main", repo], { stdio: "ignore" });
    const project = path.join(repo, "app");
    fs.mkdirSync(path.join(project, "webapp"), { recursive: true });
    fs.writeFileSync(path.join(project, "webapp", "café notes.txt"), "one\n");
    fs.writeFileSync(path.join(repo, "outside.txt"), "not this project's\n");
    const added = await request(ctx.port, "POST", "/api/projects", { headers: jsonHeaders(ctx.port), body: JSON.stringify({ path: project }) });
    const made = await request(ctx.port, "POST", "/api/sessions", { headers: jsonHeaders(ctx.port), body: JSON.stringify({ projectId: JSON.parse(added.text).project.id }) });
    const base = `/api/sessions/${JSON.parse(made.text).session.id}/git/`;
    execFileSync("git", ["add", "app"], { cwd: repo, stdio: "ignore" });
    fs.appendFileSync(path.join(project, "webapp", "café notes.txt"), "two\n");
    const status = JSON.parse((await request(ctx.port, "GET", base + "status", { headers: getHeaders(ctx.port) })).text);
    assert.deepEqual(status.files.map((f: any) => f.path), ["webapp/café notes.txt"]);
    const diff = JSON.parse((await request(ctx.port, "GET", base + "diff?path=" + encodeURIComponent(status.files[0].path), { headers: getHeaders(ctx.port) })).text);
    assert.ok(diff.lines.some((l: any) => l.t === "add" && l.text === "two"));
  } finally {
    ctx.cleanup();
    fs.rmSync(ctx.project + "-repo", { recursive: true, force: true });
  }
});
test("boxed terminal executes inside bwrap and stops exact child PID cleanly", { skip: !boxStatus().ready }, async () => {
  const ctx = await setupSession(false);
  try {
    const base = `/api/sessions/${ctx.sessionId}/terminal`;
    let output = "";
    let pid = 0;
    let exited = false;
    let resolveReady!: () => void;
    let resolveMarker!: () => void;
    let resolveExit!: () => void;
    const readyP = new Promise<void>((r) => (resolveReady = r));
    const markerP = new Promise<void>((r) => (resolveMarker = r));
    const exitP = new Promise<void>((r) => (resolveExit = r));

    const req = http.request({ host: "127.0.0.1", port: ctx.port, path: `${base}/stream`, method: "GET", headers: getHeaders(ctx.port) }, (res) => {
      assert.equal(res.statusCode, 200);
      let buf = "";
      res.on("data", (chunk) => {
        buf += chunk.toString();
        const frames = buf.split("\n\n");
        buf = frames.pop() ?? "";
        for (const frame of frames) {
          const ev = /^event:\s*(\S+)/m.exec(frame)?.[1];
          const dataLine = /^data:\s*(.+)$/m.exec(frame)?.[1];
          if (!ev || !dataLine) continue;
          const payload = JSON.parse(dataLine);
          if (ev === "ready") { pid = payload.pid; assert.equal(payload.boxed, true); resolveReady(); }
          else if (ev === "output") { output += payload.data; if (output.includes("DONE_MARKER")) resolveMarker(); }
          else if (ev === "exit") { exited = true; resolveExit(); }
        }
      });
    });
    req.end();

    await readyP;
    assert.ok(pid > 0, "received exact child PID");
    const send = await request(ctx.port, "POST", `${base}/input`, {
      headers: jsonHeaders(ctx.port),
      body: JSON.stringify({ command: "uname -n; pwd; cat .env 2>&1 || true; echo DONE_MARKER" }),
    });
    assert.equal(send.status, 200);
    await markerP;
    assert.match(output, /\bstolos\b/, "runs inside bwrap hostname stolos");
    assert.doesNotMatch(output, /super-secret-value/, "bwrap hides .env inside terminal too");

    const stop = await request(ctx.port, "POST", `${base}/stop`, { headers: jsonHeaders(ctx.port), body: "{}" });
    assert.equal(stop.status, 200);
    assert.equal(JSON.parse(stop.text).stopped, true);
    await exitP;
    assert.equal(exited, true);
    req.destroy();

    // Verify exact PID is gone shortly after stop.
    let alive = true;
    for (let i = 0; i < 20; i++) {
      try {
        process.kill(pid, 0);
        await new Promise((r) => setTimeout(r, 50));
      } catch {
        alive = false;
        break;
      }
    }
    assert.equal(alive, false, `expected child PID ${pid} to terminate`);
  } finally {
    ctx.cleanup();
  }
});

test("a chat in the home folder has a plain terminal there, with Ctrl+C, and nothing of Stolos's own in it", async () => {
  const ctx = await setupSession();
  const before = { HOME: process.env.HOME, SHELL: process.env.SHELL, STOLOS_TEST_ONLY: process.env.STOLOS_TEST_ONLY };
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-home-")));
  Object.assign(process.env, { HOME: home, SHELL: "/bin/sh", STOLOS_TEST_ONLY: "1" });
  try {
    // As a chat of OpenCode is there that belongs to no project.
    const project = ctx.store.addProject(home);
    ctx.store.addSession({ id: "ses_home", projectId: project.id, fxSessionId: null, title: "At home", createdAt: 1, updatedAt: 1, status: "idle", mode: "auto", turns: 1 });
    let said = ""; // with each command as he typed it too, so what is waited for is never written there as such
    const stream = http.get({ host: "127.0.0.1", port: ctx.port, path: "/api/sessions/ses_home/terminal/stream", headers: getHeaders(ctx.port) }, (res) => res.setEncoding("utf8").on("data", (part) => (said += part)));
    const until = async (what: RegExp) => {
      for (const end = Date.now() + 8000; !what.test(said); await new Promise((done) => setTimeout(done, 20))) assert.ok(Date.now() < end, "waited for " + what + " in " + said.replace(/\n/g, " / "));
    };
    await until(/event: ready/);
    assert.match(said, /"boxed":false/);
    const send = (what: string, body: object) => request(ctx.port, "POST", "/api/sessions/ses_home/terminal/" + what, { headers: jsonHeaders(ctx.port), body: JSON.stringify(body) });
    await send("input", { command: "pwd; echo kept > here.txt; echo none:$STOLOS_TEST_ONLY:", job: 1 });
    await until(/none::/);
    assert.ok(said.includes(home));
    assert.equal(fs.readFileSync(path.join(home, "here.txt"), "utf8"), "kept\n", "it works in his real folder");
    await send("input", { command: "echo is-'asleep'; sleep 60", job: 2 });
    await until(/is-asleep/);
    await send("interrupt", { job: 2 });
    await send("input", { command: "echo goes-'on'", job: 3 });
    await until(/goes-on/);
    assert.equal(ctx.runs.shells.stop("ses_home"), true);
    await until(/event: exit/);
    stream.destroy();
  } finally {
    for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    fs.rmSync(home, { recursive: true, force: true });
    ctx.cleanup();
  }
});
