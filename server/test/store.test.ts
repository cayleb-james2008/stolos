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

test("sessions persist and a running status returns to idle on reload", () => {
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
  assert.equal(loaded?.status, "idle");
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

test("compactSessionLog rewrites a long session log atomically and keeps every seq monotonic", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  store.addSession({ id: "ses_c", projectId: "p", fxSessionId: null, title: "C", createdAt: 1, updatedAt: 2, status: "idle", turns: 1 });
  store.appendEvent({ seq: 1, at: 1, sessionId: "ses_c", type: "turn.started", data: { turnId: "t" } });
  for (let i = 2; i <= 400; i++) {
    store.appendEvent({ seq: i, at: i, sessionId: "ses_c", type: "message.delta", data: { role: "agent", messageId: "m", text: "x" } });
  }
  store.appendEvent({ seq: 401, at: 401, sessionId: "ses_c", type: "turn.ended", data: { turnId: "t" } });
  assert.equal(store.compactSessionLog("ses_c", { minBytes: 10_000_000 }), false, "below threshold is a no-op");
  assert.equal(store.compactSessionLog("ses_c", { force: true }), true);
  const evs = store.readEvents("ses_c");
  assert.equal(evs.length, 3);
  assert.equal(evs[1].data.text, "x".repeat(399));
  assert.equal(evs[1].seq, 400);
  assert.ok(evs.every((e, i) => i === 0 || e.seq > evs[i - 1].seq));
  assert.equal(store.compactSessionLog("ses_c", { force: true }), false, "already compact");
});

test("compactSessionLog leaves image-heavy logs alone until enough merge candidates exist", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  const id = "ses_img";
  store.addSession({ id, projectId: "p", fxSessionId: null, title: "Img", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  store.appendEvent({ seq: 1, at: 1, sessionId: id, type: "user.message", data: { text: "", images: [{ mimeType: "image/png", data: "A".repeat(300_000) }] } });
  for (let i = 2; i <= 8; i++) store.appendEvent({ seq: i, at: i, sessionId: id, type: "message.delta", data: { role: "agent", messageId: "m", text: "x" } });
  assert.equal(store.compactSessionLog(id, { minBytes: 1000 }), false, "few merge candidates stay untouched");
  assert.equal(store.readEvents(id).length, 8);
  assert.equal(store.compactSessionLog(id, { force: true }), true);
  assert.equal(store.readEvents(id).length, 2);
});

test("appendEvent detects a same-size external rewrite via mtime", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  store.appendEvent({ seq: 1, at: 1, sessionId: "s", type: "a", data: {} });
  const file = store.sessionLogPath("s");
  const size = fs.statSync(file).size;
  const line2 = JSON.stringify({ seq: 2, at: 2, sessionId: "s", type: "b", data: {} });
  assert.ok(line2.length <= size);
  fs.writeFileSync(file, line2 + " ".repeat(size - line2.length));
  const st = fs.statSync(file);
  fs.utimesSync(file, st.atime, new Date(st.mtimeMs + 2000));
  store.appendEvent({ seq: 3, at: 3, sessionId: "s", type: "c", data: {} });
  assert.deepEqual(store.readEvents("s").map((e) => e.seq), [2, 3]);
});

test("snapshots save, list, restore lookup and are removed with their session", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  const p = store.addProject(tempDir("fleet-proj-"));
  store.addSession({ id: "ses_s", projectId: p.id, fxSessionId: null, title: "S", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  store.saveSnapshot({ id: "snap_1", sessionId: "ses_s", path: "a.txt", existed: true, beforeBase64: Buffer.from("old\n").toString("base64"), size: 4, at: 10, kind: "edit" });
  store.saveSnapshot({ id: "snap_2", sessionId: "ses_s", path: "b.txt", existed: false, beforeBase64: null, size: 0, at: 20 });
  const list = store.listSnapshots("ses_s");
  assert.equal(list.length, 2);
  assert.equal(list[0].path, "a.txt");
  assert.equal((list[0] as unknown as { beforeBase64?: unknown }).beforeBase64, undefined);
  assert.equal(list[0].size, 4);
  assert.equal(store.getSnapshot("ses_s", "snap_1")?.beforeBase64, Buffer.from("old\n").toString("base64"));
  assert.equal(store.getSnapshot("ses_s", "../snap_1"), null);
  assert.throws(() => store.saveSnapshot({ id: "../x", sessionId: "ses_s", path: "x", existed: false, beforeBase64: null, size: 0, at: 1 }), /Invalid snapshot id/);
  assert.equal(store.removeSession("ses_s"), true);
  assert.equal(fs.existsSync(store.snapshotsDir("ses_s")), false);
});

test("maxEventSeq reads the last persisted seq across session logs", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  store.appendEvent({ seq: 4, at: 1, sessionId: "s1", type: "a", data: {} });
  store.appendEvent({ seq: 9, at: 2, sessionId: "s2", type: "b", data: {} });
  fs.appendFileSync(path.join(dir, "sessions", "s2.jsonl"), "{torn");
  assert.equal(store.maxEventSeq(), 9);
  const huge = { seq: 42, at: 3, sessionId: "s3", type: "big", data: { text: "x".repeat(80_000) } };
  store.appendEvent(huge);
  assert.equal(store.maxEventSeq(), 42);
});

test("unreadable existing state aborts load and leaves bytes and mode untouched", () => {
  const dir = tempDir("fleet-store-");
  const statePath = path.join(dir, "state.json");
  const contents = JSON.stringify({
    version: 1,
    projects: [{ id: "prj_keep", path: "/tmp/keep", name: "keep", addedAt: 1 }],
    sessions: [],
  });
  fs.writeFileSync(statePath, contents);
  fs.chmodSync(statePath, 0o600);
  fs.chmodSync(statePath, 0o000);
  let stat: fs.Stats | null = null;
  try {
    const store = new Store(dir);
    assert.throws(
      () => store.load(),
      (err: Error & { code?: string }) => err.code === "EACCES",
    );
    stat = fs.statSync(statePath);
  } finally {
    fs.chmodSync(statePath, 0o600);
  }
  assert.equal(fs.readFileSync(statePath, "utf8"), contents);
  assert.equal((stat?.mode ?? 0) & 0o777, 0o000, "mode was unchanged while load rejected");
});

test("missing state file starts empty without creating a state file", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  store.load();
  assert.deepEqual(store.listProjects(), []);
  assert.deepEqual(store.listSessions(), []);
  assert.equal(fs.existsSync(path.join(dir, "state.json")), false);
});

test("a failed state save retries automatically after the tmp blocker clears", async () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  const first = store.addProject(tempDir("fleet-proj-"));
  store.saveNow();
  const tmp = store.statePath + ".tmp";
  fs.mkdirSync(tmp);
  const failures: string[] = [];
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    failures.push(args.map(String).join(" "));
  };
  try {
    const second = store.addProject(tempDir("fleet-proj-"));
    const failDeadline = Date.now() + 2000;
    while (failures.length === 0 && Date.now() < failDeadline) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(
      failures.some((line) => line.includes("state save failed")),
      "first save attempt failed while tmp was blocked",
    );
    fs.rmSync(tmp, { recursive: true, force: true });
    const deadline = Date.now() + 1500;
    let ids: string[] = [];
    while (Date.now() < deadline) {
      try {
        const raw = JSON.parse(fs.readFileSync(store.statePath, "utf8")) as { projects: { id: string }[] };
        ids = raw.projects.map((p) => p.id);
      } catch {
        ids = [];
      }
      if (ids.length === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.deepEqual([...ids].sort(), [first.id, second.id].sort(), "state persisted by retry without another mutation");
  } finally {
    console.error = originalError;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a failed state save is logged instead of killing the daemon from the save timer", async () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  store.addProject(tempDir("fleet-proj-"));
  store.saveNow();
  // Block the tmp path with a directory: the next save cannot write it.
  fs.mkdirSync(store.statePath + ".tmp");
  assert.doesNotThrow(() => store.saveNow());
  store.scheduleSave();
  await new Promise((resolve) => setTimeout(resolve, 300));
  fs.rmSync(store.statePath + ".tmp", { recursive: true, force: true });
  store.saveNow();
  const saved = JSON.parse(fs.readFileSync(store.statePath, "utf8"));
  assert.equal(saved.projects.length, 1);
});

test("appendEvent fails soft when the session log directory cannot be created", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  fs.writeFileSync(path.join(dir, "sessions"), "blocker\n");
  assert.doesNotThrow(() =>
    store.appendEvent({ seq: 1, at: 1, sessionId: "s", type: "notice", data: {} }),
  );
});
