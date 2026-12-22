import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store, compactEvents } from "../src/store.ts";
import type { SessionRec } from "../src/types.ts";

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("projects dedupe by real path and reject missing folders", () => {
  const store = new Store(tempDir("fleet-store-"));
  const folder = tempDir("fleet-proj-");
  const a = store.addProject(folder);
  const b = store.addProject(folder + "/");
  assert.equal(a.id, b.id);
  assert.throws(() => store.addProject(path.join(folder, "nope")), /does not exist/i);
});

test("secret workspace roots are refused on add, load and read", () => {
  const base = tempDir("fleet-secret-");
  const ssh = path.join(base, ".ssh");
  const sshSub = path.join(ssh, "sub");
  const git = path.join(base, ".git");
  const envDir = path.join(base, ".env");
  const envLocal = path.join(base, ".env.local");
  const gh = path.join(base, ".config", "gh");
  const ghSub = path.join(gh, "nested");
  const normal = path.join(base, "project");
  fs.mkdirSync(sshSub, { recursive: true });
  fs.mkdirSync(ghSub, { recursive: true });
  fs.mkdirSync(git);
  fs.mkdirSync(envDir);
  fs.mkdirSync(envLocal);
  fs.mkdirSync(normal);
  const link = path.join(base, "linked");
  fs.symlinkSync(ssh, link);
  const subLink = path.join(base, "linked-sub");
  fs.symlinkSync(sshSub, subLink);
  const envLink = path.join(base, "env-linked");
  fs.symlinkSync(envDir, envLink);

  const store = new Store(tempDir("fleet-store-"));
  for (const dir of [ssh, sshSub, git, link, subLink, envDir, envLocal, envLink, gh, ghSub]) {
    assert.throws(
      () => store.addProject(dir),
      (err: Error & { status?: number }) => err.status === 400 && /secret folders/i.test(err.message),
      "refuse " + dir,
    );
  }
  assert.deepEqual(store.listProjects(), []);
  const okProject = store.addProject(normal);
  assert.equal(okProject.path, normal);
  assert.equal(store.listProjects().length, 1);

  // A stored state file with secret roots (direct, nested, and symlinked) must not load them.
  const dir = tempDir("fleet-store-");
  const stored = {
    version: 1,
    projects: [
      { id: "prj_ssh", path: ssh, name: ".ssh", addedAt: 1 },
      { id: "prj_sub", path: sshSub, name: "sub", addedAt: 2 },
      { id: "prj_git", path: git, name: ".git", addedAt: 3 },
      { id: "prj_link", path: link, name: "linked", addedAt: 4 },
      { id: "prj_sub_link", path: subLink, name: "linked-sub", addedAt: 5 },
      { id: "prj_env", path: envDir, name: ".env", addedAt: 6 },
      { id: "prj_env_local", path: envLocal, name: ".env.local", addedAt: 7 },
      { id: "prj_env_link", path: envLink, name: "env-linked", addedAt: 8 },
      { id: "prj_gh", path: gh, name: "gh", addedAt: 10 },
      { id: "prj_gh_sub", path: ghSub, name: "nested", addedAt: 11 },
      { id: "prj_ok", path: normal, name: "project", addedAt: 9 },
    ],
    sessions: [
      { id: "ses_ssh", projectId: "prj_ssh", fxSessionId: null, title: "Ssh", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 },
      { id: "ses_link", projectId: "prj_link", fxSessionId: null, title: "Link", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 },
      { id: "ses_env", projectId: "prj_env", fxSessionId: null, title: "Env", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 },
      { id: "ses_ok", projectId: "prj_ok", fxSessionId: null, title: "Ok", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 },
    ],
  };
  fs.writeFileSync(path.join(dir, "state.json"), JSON.stringify(stored));
  const loaded = new Store(dir);
  loaded.load();
  assert.deepEqual(loaded.listProjects().map((p) => p.id), ["prj_ok"]);
  assert.deepEqual(loaded.listSessions().map((s) => s.id), ["ses_ok"]);
  for (const id of ["prj_ssh", "prj_sub", "prj_git", "prj_link", "prj_sub_link", "prj_env", "prj_env_local", "prj_env_link", "prj_gh", "prj_gh_sub"]) {
    assert.equal(loaded.getProject(id), undefined, "secret root " + id + " is refused on read");
  }
  assert.equal(loaded.getProject("prj_ok")?.path, normal);

  // Even if a secret project record is injected later, read helpers refuse it.
  loaded.state.projects.push({ id: "prj_late", path: ssh, name: ".ssh", addedAt: 99 });
  assert.equal(loaded.getProject("prj_late"), undefined);
  assert.equal(loaded.listProjects().some((p) => p.id === "prj_late"), false);
});

test("sessions persist and a running status stays until recovery settles it", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  const folder = tempDir("fleet-proj-");
  const p = store.addProject(folder);
  const rec: SessionRec = { id: "ses_1", projectId: p.id, fxSessionId: "fx_1", title: "One", createdAt: 1, updatedAt: 2, status: "running", turns: 1 };
  store.addSession(rec);
  store.appendEvent({ seq: 1, at: 5, sessionId: "ses_1", type: "turn.started", data: {} });
  store.saveNow();

  const again = new Store(dir);
  again.load();
  const loaded = again.getSession("ses_1");
  assert.equal(loaded?.status, "running");
  assert.equal(loaded?.turns, 1);
  assert.equal(again.readEvents("ses_1").length, 1);
  assert.equal(again.readEvents("ses_1")[0].type, "turn.started");
});

test("event log survives a torn last line", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  store.appendEvent({ seq: 1, at: 1, sessionId: "s", type: "a", data: {} });
  const file = path.join(dir, "sessions", "s.jsonl");
  fs.appendFileSync(file, "{broken");
  const evs = store.readEvents("s");
  assert.equal(evs.length, 1);
});

test("removing a project removes its sessions and session logs", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  const p1 = store.addProject(tempDir("fleet-proj-"));
  const p2 = store.addProject(tempDir("fleet-proj-"));
  store.addSession({ id: "ses_a", projectId: p1.id, fxSessionId: null, title: "A", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  store.addSession({ id: "ses_b", projectId: p2.id, fxSessionId: null, title: "B", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  store.appendEvent({ seq: 1, at: 1, sessionId: "ses_a", type: "notice", data: {} });
  store.appendEvent({ seq: 2, at: 2, sessionId: "ses_b", type: "notice", data: {} });
  fs.mkdirSync(path.join(dir, "logs"), { recursive: true });
  fs.writeFileSync(path.join(dir, "logs", "fx-ses_a.log"), "fx log\n");
  fs.writeFileSync(path.join(dir, "logs", "fx-ses_b.log"), "fx log\n");
  assert.equal(store.removeProject(p1.id), true);
  assert.equal(store.listProjects().length, 1);
  assert.equal(store.getSession("ses_a"), undefined);
  assert.ok(store.getSession("ses_b"));
  assert.equal(fs.existsSync(path.join(dir, "sessions", "ses_a.jsonl")), false);
  assert.equal(fs.existsSync(path.join(dir, "logs", "fx-ses_a.log")), false);
  assert.equal(fs.existsSync(path.join(dir, "sessions", "ses_b.jsonl")), true);
  assert.equal(fs.existsSync(path.join(dir, "logs", "fx-ses_b.log")), true);
});

test("a corrupt state file is quarantined instead of overwritten", () => {
  for (const bad of ["{not json", JSON.stringify({ version: 1, projects: {}, sessions: [] }), JSON.stringify({ version: 1, projects: [], sessions: [null] })]) {
    const dir = tempDir("fleet-store-");
    fs.writeFileSync(path.join(dir, "state.json"), bad);
    const store = new Store(dir);
    store.load();
    assert.deepEqual(store.listProjects(), []);
    assert.deepEqual(store.listSessions(), []);
    const files = fs.readdirSync(dir).filter((f) => f.startsWith("state.json.corrupt-"));
    assert.equal(files.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, files[0]), "utf8"), bad);
  }
});

test("appendEvent terminates a torn last line before writing the next event", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  store.appendEvent({ seq: 1, at: 1, sessionId: "s", type: "a", data: {} });
  fs.appendFileSync(path.join(dir, "sessions", "s.jsonl"), '{"seq":2,"broken"');
  store.appendEvent({ seq: 3, at: 3, sessionId: "s", type: "c", data: {} });
  const evs = store.readEvents("s");
  assert.deepEqual(evs.map((e) => e.seq), [1, 3]);
});

test("readEvents returns the full log by default and honors an explicit tail limit", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  const lines = [JSON.stringify({ seq: 1, at: 1, sessionId: "s", type: "user.message", data: { text: "first" } })];
  for (let i = 2; i <= 4010; i++) {
    lines.push(JSON.stringify({ seq: i, at: i, sessionId: "s", type: "message.delta", data: { text: "" } }));
  }
  fs.mkdirSync(path.join(dir, "sessions"), { recursive: true });
  fs.writeFileSync(path.join(dir, "sessions", "s.jsonl"), lines.join("\n") + "\n");
  const all = store.readEvents("s");
  assert.equal(all.length, 4010);
  assert.equal(all[0].type, "user.message");
  const tail = store.readEvents("s", 5);
  assert.equal(tail.length, 5);
  assert.equal(tail[4].seq, 4010);
});

test("compactEvents merges consecutive deltas and tool updates without losing final state", () => {
  const events = [
    { seq: 1, at: 1, sessionId: "s", type: "turn.started", data: { turnId: "t1" } },
    { seq: 2, at: 2, sessionId: "s", type: "message.delta", data: { role: "agent", messageId: "m1", text: "Hel" } },
    { seq: 3, at: 3, sessionId: "s", type: "message.delta", data: { role: "agent", messageId: "m1", text: "lo" } },
    { seq: 4, at: 4, sessionId: "s", type: "message.delta", data: { role: "agent", messageId: "m2", text: "other" } },
    { seq: 5, at: 5, sessionId: "s", type: "tool.update", data: { tool: { toolCallId: "x", status: "in_progress" } } },
    { seq: 6, at: 6, sessionId: "s", type: "tool.update", data: { tool: { toolCallId: "x", status: "completed" } } },
    { seq: 7, at: 7, sessionId: "s", type: "turn.ended", data: { turnId: "t1" } },
    { seq: 8, at: 8, sessionId: "s", type: "turn.started", data: { turnId: "t2" } },
    { seq: 9, at: 9, sessionId: "s", type: "message.delta", data: { role: "agent", messageId: "m1", text: "next" } },
  ];
  const out = compactEvents(events);
  assert.deepEqual(out.map((e) => e.seq), [1, 3, 4, 6, 7, 8, 9]);
  assert.equal(out[1].data.text, "Hello");
  assert.equal((out[3].data.tool as { status: string }).status, "completed");
  assert.equal(out[6].data.text, "next");
});
