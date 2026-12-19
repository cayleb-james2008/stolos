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
