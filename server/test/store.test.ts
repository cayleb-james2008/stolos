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
  assert.equal(store.removeProject(p1.id), true);
  assert.equal(store.listProjects().length, 1);
  assert.equal(store.getSession("ses_a"), undefined);
  assert.ok(store.getSession("ses_b"));
  assert.equal(fs.existsSync(path.join(dir, "sessions", "ses_a.jsonl")), false);
  assert.equal(fs.existsSync(path.join(dir, "sessions", "ses_b.jsonl")), true);
});

test("a corrupt state file is quarantined instead of overwritten", () => {
  const dir = tempDir("fleet-store-");
  fs.writeFileSync(path.join(dir, "state.json"), "{not json");
  const store = new Store(dir);
  store.load();
  assert.deepEqual(store.listProjects(), []);
  const files = fs.readdirSync(dir).filter((f) => f.startsWith("state.json.corrupt-"));
  assert.equal(files.length, 1);
  assert.equal(fs.readFileSync(path.join(dir, files[0]), "utf8"), "{not json");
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
