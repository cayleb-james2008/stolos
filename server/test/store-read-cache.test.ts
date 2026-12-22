import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Runs } from "../src/run/runs.ts";
import { searchRuns } from "../src/run-search.ts";
import { COMPACTED_CACHE_LIMITS, EVENT_CACHE_LIMITS } from "../src/store-events.ts";
import type { FleetEvent } from "../src/types.ts";

function tempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("readEvents stays correct across appends, external rewrites, and removal", () => {
  const dir = tempDir("fleet-store-");
  const store = new Store(dir);
  store.addSession({ id: "s", projectId: "p", fxSessionId: null, title: "S", createdAt: 1, updatedAt: 1, status: "idle", turns: 0 });
  store.appendEvent({ seq: 1, at: 1, sessionId: "s", type: "notice", data: { text: "one" } });
  assert.equal(store.readEvents("s").length, 1);

  // Append through the store: the next read must see both events.
  store.appendEvent({ seq: 2, at: 2, sessionId: "s", type: "notice", data: { text: "two" } });
  const after = store.readEvents("s");
  assert.equal(after.length, 2);
  assert.equal(after[1].seq, 2);

  // External rewrite (compaction/another writer) with a forced newer mtime must be picked up.
  const file = path.join(dir, "sessions", "s.jsonl");
  const rewritten = JSON.stringify({ seq: 9, at: 9, sessionId: "s", type: "notice", data: { text: "rewritten" } }) + "\n";
  fs.writeFileSync(file, rewritten);
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(file, future, future);
  const reread = store.readEvents("s");
  assert.equal(reread.length, 1);
  assert.equal(reread[0].seq, 9);

  // Tail limits still slice the full parsed log.
  store.appendEvent({ seq: 10, at: 10, sessionId: "s", type: "notice", data: {} });
  const tail = store.readEvents("s", 1);
  assert.equal(tail.length, 1);
  assert.equal(tail[0].seq, 10);

  store.removeSession("s");
  assert.deepEqual(store.readEvents("s"), []);
});

function addSessionRec(store: Store, id: string, title = "Run"): void {
  store.addSession({ id, projectId: "prj_test", fxSessionId: null, title, createdAt: 1, updatedAt: 1, status: "idle", turns: 0 });
}

function event(seq: number, sessionId: string, type: string, data: Record<string, unknown>): FleetEvent {
  return { seq, at: seq, sessionId, type, data };
}

test("readEvents tail scan skips corrupt lines, handles multibyte chunk boundaries and does not cache huge raw arrays", () => {
  const dir = tempDir("fleet-tail-");
  const store = new Store(dir);
  addSessionRec(store, "s");
  const big = "漢字テスト".repeat(9000); // ~243 KB UTF-8, crosses several 64 KB tail chunks
  const events = [
    event(1, "s", "notice", { text: big }),
    event(2, "s", "notice", { text: "two" }),
    event(3, "s", "notice", { text: "three" }),
  ];
  const file = store.sessionLogPath("s");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, [JSON.stringify(events[0]), "{broken", "", JSON.stringify(events[1]), JSON.stringify(events[2]), "{torn"].join("\n"));
  const tail = store.readEvents("s", 3);
  assert.deepEqual(tail.map((e) => e.seq), [1, 2, 3]);
  assert.equal(tail[0].data.text, big, "multibyte line decoded exactly across chunk boundaries");
  assert.deepEqual(store.readEvents("s", 1).map((e) => e.seq), [3]);
  assert.deepEqual(store.readEvents("s", 10).map((e) => e.seq), [1, 2, 3]);

  // A fresh reader with no raw cache also scans only the tail and returns the same events.
  const fresh = new Store(dir);
  assert.deepEqual(fresh.readEvents("s", 2).map((e) => e.seq), [2, 3]);
  // Trailing newline and no-trailing-newline files behave like the old split("\\n") reader.
  fs.writeFileSync(file, JSON.stringify(events[0]) + "\n" + JSON.stringify(events[1]) + "\n");
  assert.deepEqual(fresh.readEvents("s", 2).map((e) => e.seq), [1, 2]);
});

test("compacted cache is invalidated by append, same-size rewrite, compaction and removal", () => {
  const dir = tempDir("fleet-cache-");
  const store = new Store(dir);
  const sid = "ses_cache";
  addSessionRec(store, sid, "Cache run");
  const runs = new Runs({ store, fxPath: path.join(dir, "missing-fx") });
  try {
    store.appendEvent(event(1, sid, "turn.started", { turnId: "t1" }));
    store.appendEvent(event(2, sid, "message.delta", { turnId: "t1", role: "assistant", messageId: "m1", text: "a" }));
    store.appendEvent(event(3, sid, "message.delta", { turnId: "t1", role: "assistant", messageId: "m1", text: "b" }));
    store.appendEvent(event(4, sid, "turn.ended", { stopReason: "end_turn" }));
    assert.deepEqual(runs.events.eventsFor(sid).map((e) => e.seq), [1, 3, 4], "deltas compacted and cached");
    assert.equal(runs.events.eventsPage(sid, { limit: 2 }).totalEvents, 3);
    const logs = (store as unknown as { logs: { compactedCache: Map<string, unknown>; eventCache: Map<string, unknown> } }).logs;
    assert.equal(logs.compactedCache.has(sid), true);

    // A new event is visible immediately on the next page/read/search, never behind the cache.
    store.appendEvent(event(5, sid, "notice", { text: "fresh-after-cache", tone: "info" }));
    assert.equal(logs.compactedCache.has(sid), false, "append invalidates compacted cache");
    const page = runs.events.eventsPage(sid, { limit: 2 });
    assert.deepEqual(page.events.map((e) => e.seq), [4, 5]);
    assert.equal(page.totalEvents, 4);
    assert.equal(page.events[1].data.text, "fresh-after-cache");
    const found = searchRuns(store, "fresh-after-cache");
    assert.equal(found.results.length, 1, "search tail read sees the appended event");
    assert.equal(found.results[0].seq, 5);

    // Same-size external rewrite with the same mtime is still detected (ctime/ino stamp changes).
    const file = store.sessionLogPath(sid);
    const oldLine = JSON.stringify(event(9, sid, "notice", { text: "AAAA" }));
    fs.writeFileSync(file, oldLine + "\n");
    // Pin mtime to a whole millisecond so utimes can restore the exact same stamp below.
    const fixed = new Date(Math.floor(Date.now() / 1000) * 1000);
    fs.utimesSync(file, fixed, fixed);
    // Warm both caches on this small file, then rewrite to the same byte length and mtime.
    assert.equal(store.readEvents(sid)[0].data.text, "AAAA");
    assert.equal(runs.events.eventsFor(sid)[0].data.text, "AAAA");
    const cachedStampStat = fs.statSync(file);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    const newLine = JSON.stringify(event(9, sid, "notice", { text: "BBBB" }));
    assert.equal(Buffer.byteLength(newLine), Buffer.byteLength(oldLine), "same byte size");
    fs.writeFileSync(file, newLine + "\n");
    fs.utimesSync(file, cachedStampStat.atime, cachedStampStat.mtime);
    const rewritten = fs.statSync(file);
    assert.equal(rewritten.size, cachedStampStat.size, "size unchanged");
    assert.equal(rewritten.mtimeMs, cachedStampStat.mtimeMs, "mtime unchanged");
    assert.equal(rewritten.ino, cachedStampStat.ino, "inode unchanged");
    assert.notEqual(rewritten.ctimeMs, cachedStampStat.ctimeMs, "ctime changed on same-mtime rewrite");
    assert.equal(store.readEvents(sid)[0].data.text, "BBBB", "raw cache detects same-size rewrite");
    assert.equal(runs.events.eventsFor(sid)[0].data.text, "BBBB", "compacted cache detects same-size rewrite");

    // Compaction rewrites and renames the file; cached compacted output must still be fresh.
    const compactDir = tempDir("fleet-compact-cache-");
    const compactStore = new Store(compactDir);
    addSessionRec(compactStore, "c");
    for (let i = 1; i <= 6; i++) compactStore.appendEvent(event(i, "c", "message.delta", { turnId: "t", role: "assistant", messageId: "m", text: String(i) }));
    assert.equal(compactStore.readCompactedEvents("c").length, 1);
    assert.equal(compactStore.compactSessionLog("c", { force: true }), true);
    const compactLogs = (compactStore as unknown as { logs: { compactedCache: Map<string, unknown>; eventCache: Map<string, unknown> } }).logs;
    assert.equal(compactLogs.compactedCache.has("c"), false, "compaction invalidates compacted cache");
    const afterCompact = compactStore.readCompactedEvents("c");
    assert.equal(afterCompact.length, 1);
    assert.equal(afterCompact[0].data.text, "123456");

    // forget (session removal) clears both caches.
    compactStore.readEvents("c");
    assert.equal(compactLogs.eventCache.has("c"), true);
    compactStore.removeSession("c");
    assert.equal(compactLogs.eventCache.has("c"), false);
    assert.equal(compactLogs.compactedCache.has("c"), false);
    assert.deepEqual(compactStore.readEvents("c"), []);
  } finally {
    runs.dispose();
  }
});

test("raw and compacted caches stay inside their session and event bounds", () => {
  const dir = tempDir("fleet-bounds-");
  const store = new Store(dir);
  const logs = (store as unknown as {
    logs: {
      compactedCache: Map<string, { events: FleetEvent[]; sourceBytes: number }>;
      compactedTotals: { events: number; sourceBytes: number };
      eventCache: Map<string, { events: FleetEvent[]; sourceBytes: number }>;
      eventTotals: { events: number; sourceBytes: number };
    };
  }).logs;

  // More sessions than the compacted cache allows: oldest entries are evicted.
  for (let i = 0; i < COMPACTED_CACHE_LIMITS.sessions + 3; i++) {
    const sid = "cmp_" + i;
    const file = store.sessionLogPath(sid);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(event(1, sid, "notice", { text: "x" })) + "\n");
    assert.equal(store.readCompactedEvents(sid).length, 1);
    assert.ok(logs.compactedCache.size <= COMPACTED_CACHE_LIMITS.sessions);
    assert.ok(logs.compactedTotals.events <= COMPACTED_CACHE_LIMITS.events);
    assert.ok(logs.compactedTotals.sourceBytes <= COMPACTED_CACHE_LIMITS.sourceBytes);
  }
  assert.equal(logs.compactedCache.size, COMPACTED_CACHE_LIMITS.sessions);

  // More sessions than the raw cache allows.
  for (let i = 0; i < EVENT_CACHE_LIMITS.sessions + 3; i++) {
    const sid = "raw_" + i;
    const file = store.sessionLogPath(sid);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(event(1, sid, "notice", { text: "r" })) + "\n");
    assert.equal(store.readEvents(sid).length, 1);
    assert.ok(logs.eventCache.size <= EVENT_CACHE_LIMITS.sessions);
    assert.ok(logs.eventTotals.events <= EVENT_CACHE_LIMITS.events);
    assert.ok(logs.eventTotals.sourceBytes <= EVENT_CACHE_LIMITS.sourceBytes);
  }
  assert.equal(logs.eventCache.size, EVENT_CACHE_LIMITS.sessions);

  // Event-count bound: three ~7k-event logs cannot all fit in the 20k-event raw cache.
  const dir2 = tempDir("fleet-bounds-events-");
  const store2 = new Store(dir2);
  const logs2 = (store2 as unknown as { logs: { eventCache: Map<string, unknown>; eventTotals: { events: number; sourceBytes: number } } }).logs;
  for (let s = 0; s < 3; s++) {
    const sid = "big_" + s;
    const file = store2.sessionLogPath(sid);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const parts: string[] = [];
    for (let i = 1; i <= 7000; i++) parts.push(JSON.stringify(event(i, sid, "notice", { text: "n" })));
    fs.writeFileSync(file, parts.join("\n") + "\n");
    assert.equal(store2.readEvents(sid).length, 7000);
    assert.ok(logs2.eventCache.size <= EVENT_CACHE_LIMITS.sessions);
    assert.ok(logs2.eventTotals.events <= EVENT_CACHE_LIMITS.events);
    assert.ok(logs2.eventTotals.sourceBytes <= EVENT_CACHE_LIMITS.sourceBytes);
  }
  assert.ok(logs2.eventCache.size <= 2, "event-count bound evicts the oldest large entry");
});

test("50k-event synthetic log pages and searches inside the documented time and memory bounds", () => {
  const dir = tempDir("fleet-50k-");
  const store = new Store(dir);
  const sid = "ses_50k";
  addSessionRec(store, sid, "Large run");
  const file = store.sessionLogPath(sid);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, "w");
  const total = 50_000;
  let compactedExpected = 0;
  try {
    let batch = "";
    for (let seq = 1; seq <= total; seq++) {
      let ev: FleetEvent;
      const mod = seq % 10;
      if (mod === 2 || mod === 3) {
        // Consecutive deltas collapse into one compacted event.
        ev = event(seq, sid, "message.delta", { turnId: "t" + Math.floor(seq / 10), role: "assistant", messageId: "m" + Math.floor(seq / 10), text: "chunk " + seq });
        if (mod === 2) compactedExpected++;
      } else {
        compactedExpected++;
        const text = seq === total - 10 ? "50k-needle near the tail" : "line " + seq;
        ev = event(seq, sid, "notice", { text, tone: "info" });
      }
      batch += JSON.stringify(ev) + "\n";
      if (seq % 500 === 0) {
        fs.writeSync(fd, batch);
        batch = "";
      }
    }
    if (batch) fs.writeSync(fd, batch);
  } finally {
    fs.closeSync(fd);
  }

  const runs = new Runs({ store, fxPath: path.join(dir, "missing-fx") });
  try {
    const beforeMem = process.memoryUsage();
    const t0 = performance.now();
    const first = runs.events.eventsPage(sid, { limit: 200 });
    const coldMs = performance.now() - t0;
    assert.equal(first.events.length, 200);
    assert.equal(first.totalEvents, compactedExpected);
    assert.equal(first.hasEarlier, true);

    const t1 = performance.now();
    let cursor = first.events[0].seq;
    for (let pageNo = 0; pageNo < 20; pageNo++) {
      const page = runs.events.eventsPage(sid, { limit: 200, before: cursor });
      assert.equal(page.events.length, 200, "warm page " + pageNo);
      cursor = page.events[0].seq;
    }
    const warmMs = performance.now() - t1;

    const t2 = performance.now();
    const found = searchRuns(store, "50k-needle");
    const searchMs = performance.now() - t2;
    assert.equal(found.results.length, 1);
    assert.equal(found.results[0].seq, total - 10);
    assert.equal(found.truncated, true, "search truthfully reports the 5000-event per-run tail budget");
    assert.equal(found.eventsScanned, 5000);

    const totalMs = coldMs + warmMs + searchMs;
    const afterMem = process.memoryUsage();
    const rssDelta = afterMem.rss - beforeMem.rss;
    const heapDelta = afterMem.heapUsed - beforeMem.heapUsed;
    console.log(`[B10 50k] cold=${coldMs.toFixed(1)}ms warm20=${warmMs.toFixed(1)}ms search=${searchMs.toFixed(1)}ms total=${totalMs.toFixed(1)}ms rssDelta=${(rssDelta / 1048576).toFixed(1)}MB heapDelta=${(heapDelta / 1048576).toFixed(1)}MB`);
    assert.ok(coldMs < 5000, `cold 50k page ${coldMs.toFixed(1)}ms under 5000ms`);
    assert.ok(warmMs < 2000, `20 warm cached pages ${warmMs.toFixed(1)}ms under 2000ms`);
    assert.ok(searchMs < 2000, `50k tail search ${searchMs.toFixed(1)}ms under 2000ms`);
    assert.ok(totalMs < 8000, `total ${totalMs.toFixed(1)}ms under 8000ms`);
    assert.ok(rssDelta < 200 * 1024 * 1024, `rss delta ${(rssDelta / 1048576).toFixed(1)}MB under 200MB`);
    assert.ok(heapDelta < 160 * 1024 * 1024, `heap delta ${(heapDelta / 1048576).toFixed(1)}MB under 160MB`);
  } finally {
    runs.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});