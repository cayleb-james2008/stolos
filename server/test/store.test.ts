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

test("snapshots save, list, restore lookup and are removed with their session", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  const p = store.addProject(tempDir("fleet-proj-"));
  store.addSession({ id: "ses_s", projectId: p.id, fxSessionId: null, title: "S", createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  store.saveSnapshot({ id: "snap_1", sessionId: "ses_s", path: "a.txt", existed: true, before: "old\n", at: 10, kind: "edit" });
  store.saveSnapshot({ id: "snap_2", sessionId: "ses_s", path: "b.txt", existed: false, before: null, at: 20 });
  const list = store.listSnapshots("ses_s");
  assert.equal(list.length, 2);
  assert.equal(list[0].path, "a.txt");
  assert.equal((list[0] as unknown as { before?: unknown }).before, undefined);
  assert.equal(list[0].size, 4);
  assert.equal(store.getSnapshot("ses_s", "snap_1")?.before, "old\n");
  assert.equal(store.getSnapshot("ses_s", "../snap_1"), null);
  assert.throws(() => store.saveSnapshot({ id: "../x", sessionId: "ses_s", path: "x", existed: false, before: null, at: 1 }), /Invalid snapshot id/);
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
