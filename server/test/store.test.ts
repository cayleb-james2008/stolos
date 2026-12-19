import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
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
