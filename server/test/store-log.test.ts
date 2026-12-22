import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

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
