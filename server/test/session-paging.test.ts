import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Runs } from "../src/run/runs.ts";
import { createHttpServer } from "../src/server.ts";
import { EVENT_PAGE_DEFAULT, EVENT_PAGE_MAX } from "../src/run/events.ts";

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "fleet-paging-"));
}

function addSession(store: Store, id: string, title = "Paged run"): string {
  const dir = tempRoot();
  const project = store.addProject(dir);
  store.addSession({ id, projectId: project.id, fxSessionId: null, title, createdAt: 1, updatedAt: 2, status: "idle", turns: 0 });
  return project.id;
}

function event(seq: number, sessionId: string, type: string, data: Record<string, unknown>) {
  return { seq, at: seq, sessionId, type, data };
}

test("eventsPage pages over compacted events and keeps seq order", () => {
  const root = tempRoot();
  const store = new Store(path.join(root, "data"));
  store.load();
  const sid = "ses_page";
  addSession(store, sid);
  store.appendEvent(event(1, sid, "turn.started", { turnId: "t1" }));
  store.appendEvent(event(2, sid, "message.delta", { turnId: "t1", role: "assistant", messageId: "m1", text: "a" }));
  store.appendEvent(event(3, sid, "message.delta", { turnId: "t1", role: "assistant", messageId: "m1", text: "b" }));
  store.appendEvent(event(4, sid, "turn.ended", { stopReason: "end_turn" }));
  for (let i = 5; i <= 10; i++) store.appendEvent(event(i, sid, "notice", { text: "n" + i, tone: "info" }));
  const runs = new Runs({ store, fxPath: path.join(root, "missing-fx") });
  try {
    assert.equal(runs.events.eventsFor(sid).length, 9, "two consecutive deltas compact into one event");
    const last = runs.events.eventsPage(sid, { limit: 3 });
    assert.deepEqual(last.events.map((e) => e.seq), [8, 9, 10]);
    assert.equal(last.hasEarlier, true);
    assert.equal(last.oldestSeq, 8);
    assert.equal(last.totalEvents, 9);
    assert.equal(last.limit, 3);

    const mid = runs.events.eventsPage(sid, { limit: 3, before: 8 });
    assert.deepEqual(mid.events.map((e) => e.seq), [5, 6, 7]);
    assert.equal(mid.hasEarlier, true);
    assert.equal(mid.oldestSeq, 5);

    const first = runs.events.eventsPage(sid, { limit: 3, before: 5 });
    assert.deepEqual(first.events.map((e) => e.seq), [1, 3, 4]);
    assert.equal(first.hasEarlier, false);
    assert.equal(first.oldestSeq, 1);

    const empty = runs.events.eventsPage(sid, { before: 1 });
    assert.deepEqual(empty.events, []);
    assert.equal(empty.hasEarlier, false);
    assert.equal(empty.oldestSeq, null);

    const all = runs.events.eventsPage(sid);
    assert.equal(all.events.length, 9);
    assert.equal(all.limit, EVENT_PAGE_DEFAULT);
    assert.equal(all.hasEarlier, false);

    const huge = runs.events.eventsPage(sid, { limit: 9999 });
    assert.equal(huge.limit, EVENT_PAGE_MAX);
    assert.equal(huge.events.length, 9);

    const above = runs.events.eventsPage(sid, { before: 999, limit: 3 });
    assert.deepEqual(above.events.map((e) => e.seq), [8, 9, 10]);
    assert.equal(above.hasEarlier, true);
    assert.deepEqual(last.metaEvents, [], "no metadata before the first page");
  } finally {
    runs.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function request(port: number, url: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: url, method: "GET", headers: { host: "127.0.0.1:" + port } }, (res) => {
      let text = "";
      res.on("data", (d) => (text += d.toString()));
      res.on("end", () => resolve({ status: res.statusCode || 0, text }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("a page that begins in the middle of a turn still says what is running and what he was asked", () => {
  const root = tempRoot();
  const store = new Store(path.join(root, "data"));
  store.load();
  const sid = "ses_long";
  addSession(store, sid);
  const kinds = (page: { metaEvents: { seq: number }[] }) => page.metaEvents.map((e) => e.seq);
  const log: [string, Record<string, unknown>][] = [
    ["user.message", { text: "first" }], ["turn.started", { turnId: "t1" }], ["turn.ended", { turnId: "t1" }],
    ["user.message", { text: "the long one" }], ["turn.started", { turnId: "t2" }],
    ["ask", { id: "a1" }], ["ask.done", { id: "a1", choice: "yes" }], ["ask", { id: "a2" }],
    ...Array.from({ length: 6 }, (_, i): [string, Record<string, unknown>] => ["notice", { text: "n" + i }]),
    ["turn.ended", { turnId: "t2" }], ["notice", { text: "later" }],
  ];
  log.forEach(([type, data], i) => store.appendEvent(event(i + 1, sid, type, data)));
  const runs = new Runs({ store, fxPath: path.join(root, "missing-fx") });
  try {
    assert.deepEqual(kinds(runs.events.eventsPage(sid, { limit: 3, before: 14 })), [4, 5, 8]);
    assert.deepEqual(kinds(runs.events.eventsPage(sid, { limit: 1 })), [], "nothing is running any more");
  } finally {
    runs.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("eventsPage carries earlier commands and latest usage/config/gate metadata", () => {
  const root = tempRoot();
  const store = new Store(path.join(root, "data"));
  store.load();
  const sid = "ses_meta";
  addSession(store, sid);
  store.appendEvent(event(1, sid, "commands", { commands: [{ name: "old" }] }));
  store.appendEvent(event(2, sid, "usage", { used: 1, size: 10 }));
  store.appendEvent(event(3, sid, "config", { configOptions: [{ id: "m" }] }));
  store.appendEvent(event(4, sid, "gate", { result: { verdict: "VERIFIED" } }));
  store.appendEvent(event(5, sid, "usage", { used: 2, size: 10 }));
  store.appendEvent(event(6, sid, "commands", { commands: [{ name: "new" }] }));
  for (let i = 7; i <= 12; i++) store.appendEvent(event(i, sid, "notice", { text: "n" + i, tone: "info" }));
  const runs = new Runs({ store, fxPath: path.join(root, "missing-fx") });
  try {
    const page = runs.events.eventsPage(sid, { limit: 3 });
    assert.deepEqual(page.events.map((e) => e.seq), [10, 11, 12]);
    assert.deepEqual(page.metaEvents.map((e) => [e.seq, e.type]), [
      [1, "commands"],
      [3, "config"],
      [4, "gate"],
      [5, "usage"],
      [6, "commands"],
    ], "all commands lists plus latest usage/config/gate before the page, in seq order");
    const full = runs.events.eventsPage(sid);
    assert.deepEqual(full.metaEvents, [], "full page needs no metadata replay");
    const older = runs.events.eventsPage(sid, { limit: 3, before: 10 });
    assert.deepEqual(older.metaEvents.map((e) => e.seq), [1, 3, 4, 5, 6]);
    const earliest = runs.events.eventsPage(sid, { limit: 3, before: 5 });
    assert.deepEqual(earliest.metaEvents.map((e) => [e.seq, e.type]), [[1, "commands"]]);
    const firstPage = runs.events.eventsPage(sid, { limit: 3, before: 4 });
    assert.deepEqual(firstPage.events.map((e) => e.seq), [1, 2, 3]);
    assert.deepEqual(firstPage.metaEvents, []);
  } finally {
    runs.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("session replay routes return bounded pages and reject bad cursors", async () => {
  const root = tempRoot();
  const web = path.join(root, "web");
  fs.mkdirSync(web);
  const store = new Store(path.join(root, "data"));
  store.load();
  const sid = "ses_http";
  addSession(store, sid);
  for (let i = 1; i <= 5; i++) store.appendEvent(event(i, sid, "notice", { text: "n" + i, tone: "info" }));
  const runs = new Runs({ store, fxPath: path.join(root, "missing-fx") });
  const server = createHttpServer({ runs, store, staticDir: web, port: 1 });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  try {
    const small = await request(port, `/api/sessions/${sid}?eventsLimit=2`);
    assert.equal(small.status, 200);
    const smallBody = JSON.parse(small.text);
    assert.deepEqual(smallBody.events.map((e: { seq: number }) => e.seq), [4, 5]);
    assert.deepEqual(smallBody.metaEvents, []);
    assert.deepEqual(smallBody.paging, { hasEarlier: true, oldestSeq: 4, limit: 2, totalEvents: 5 });

    const older = await request(port, `/api/sessions/${sid}/events?before=4&limit=2`);
    assert.equal(older.status, 200);
    const olderBody = JSON.parse(older.text);
    assert.deepEqual(olderBody.events.map((e: { seq: number }) => e.seq), [2, 3]);
    assert.deepEqual(olderBody.paging, { hasEarlier: true, oldestSeq: 2, limit: 2, totalEvents: 5 });

    const oldest = await request(port, `/api/sessions/${sid}/events?before=2`);
    assert.equal(oldest.status, 200);
    const oldestBody = JSON.parse(oldest.text);
    assert.deepEqual(oldestBody.events.map((e: { seq: number }) => e.seq), [1]);
    assert.equal(oldestBody.paging.hasEarlier, false);
    assert.equal(oldestBody.paging.oldestSeq, 1);

    const full = await request(port, `/api/sessions/${sid}`);
    assert.equal(full.status, 200);
    const fullBody = JSON.parse(full.text);
    assert.equal(fullBody.events.length, 5);
    assert.equal(fullBody.paging.hasEarlier, false);

    for (const bad of ["before=abc", "before=1.5", "before=-1", "limit=0", "limit=1001", "limit=abc"]) {
      const res = await request(port, `/api/sessions/${sid}/events?${bad}`);
      assert.equal(res.status, 400, bad);
    }
    assert.equal((await request(port, `/api/sessions/${sid}?eventsLimit=0`)).status, 400);
    assert.equal((await request(port, "/api/sessions/missing/events")).status, 404);
    assert.equal((await request(port, "/api/sessions/%E0%A4%A/events")).status, 400);
  } finally {
    runs.dispose();
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
