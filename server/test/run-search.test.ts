import test from "node:test";
import assert from "node:assert/strict";
import { searcher } from "../../shared/search-text.ts";
import { MAX_RUN_SEARCH_QUERY, parseRunSearchQuery, searchRuns, wordForWord, type RunSearchStore } from "../src/run-search.ts";
import type { FleetEvent, SessionRec } from "../src/types.ts";

function session(id: string, title: string, updatedAt: number, projectId = "prj_1"): SessionRec {
  return { id, projectId, fxSessionId: null, title, createdAt: updatedAt, updatedAt, status: "idle", turns: 1 };
}

function fakeStore(entries: Array<{ session: SessionRec; events: FleetEvent[] }>): RunSearchStore {
  return {
    listSessions: () => entries.map((e) => e.session),
    readEvents: (id: string) => entries.find((e) => e.session.id === id)?.events ?? [],
  };
}

test("run search validates queries and returns nothing for an empty query", () => {
  const store = fakeStore([{ session: session("s1", "Run", 1), events: [{ seq: 1, at: 1, sessionId: "s1", type: "notice", data: { text: "needle" } }] }]);
  assert.deepEqual(parseRunSearchQuery("  needle  "), { ok: true, query: "needle" });
  assert.deepEqual(parseRunSearchQuery(null), { ok: true, query: "" });
  assert.deepEqual(parseRunSearchQuery(undefined), { ok: true, query: "" });
  assert.deepEqual(parseRunSearchQuery("   "), { ok: true, query: "" });
  assert.deepEqual(parseRunSearchQuery("x".repeat(MAX_RUN_SEARCH_QUERY)), { ok: true, query: "x".repeat(MAX_RUN_SEARCH_QUERY) });
  assert.deepEqual(parseRunSearchQuery(" " + "x".repeat(MAX_RUN_SEARCH_QUERY) + " "), { ok: true, query: "x".repeat(MAX_RUN_SEARCH_QUERY) }, "length is checked after trim");
  assert.equal(parseRunSearchQuery(123).ok, false);
  assert.equal(parseRunSearchQuery("x".repeat(MAX_RUN_SEARCH_QUERY + 1)).ok, false);
  const empty = searchRuns(store, "   ");
  assert.deepEqual(empty, { query: "", results: [], truncated: false, sessionsScanned: 0, eventsScanned: 0 });
});

test("run search matches messages, tool text, proofs and titles across runs, newest run first", () => {
  const older = session("ses_old", "Older alpha", 10, "prj_a");
  const newer = session("ses_new", "Newer run", 20, "prj_b");
  const store = fakeStore([
    {
      session: older,
      events: [
        { seq: 1, at: 1, sessionId: older.id, type: "user.message", data: { text: "please fix the alpha bug", images: [{ data: "alpha-secret-base64" }] } },
        { seq: 2, at: 2, sessionId: older.id, type: "notice", data: { text: "ordinary notice" } },
      ],
    },
    {
      session: newer,
      events: [
        { seq: 1, at: 3, sessionId: newer.id, type: "message.delta", data: { role: "agent", text: "the alpha value is ready" } },
        { seq: 2, at: 4, sessionId: newer.id, type: "tool.update", data: { tool: { toolCallId: "t1", title: "Run alpha check", name: "shell", rawInput: { command: "node alpha.mjs" }, rawOutput: { stdout: "alpha-ok" }, content: [{ type: "text", text: "alpha detail" }] } } },
        { seq: 3, at: 5, sessionId: newer.id, type: "gate", data: { result: { verdict: "VERIFIED", summary: "alpha proof", receiptText: "check 1 pass 0 node alpha.mjs" } } },
      ],
    },
  ]);
  const res = searchRuns(store, "ALPHA");
  assert.equal(res.query, "ALPHA");
  assert.equal(res.truncated, false);
  assert.equal(res.sessionsScanned, 2);
  assert.equal(res.results[0].sessionId, "ses_new");
  assert.deepEqual(res.results.map((r) => r.sessionId), ["ses_new", "ses_new", "ses_new", "ses_old", "ses_old"]);
  assert.deepEqual(res.results.map((r) => r.kind), ["Fleet", "Tool", "Proof", "Run", "You"]);
  assert.ok(res.results.some((r) => r.snippet.includes("alpha-ok")));
  assert.ok(res.results.some((r) => r.snippet.includes("alpha proof")));
  assert.ok(res.results.some((r) => r.kind === "Run" && r.sessionId === "ses_old" && r.seq === 0));
  assert.equal(res.results.some((r) => r.snippet.includes("alpha-secret-base64")), false);
});

test("words he remembers find what was said, whatever its order and its commas; word for word comes first", () => {
  const search = searcher("menu slowly");
  assert.deepEqual(search("Take your time with the menu, slowly"), { snippet: "…your time with the menu, slowly", apart: true });
  assert.deepEqual([search("the menu slowly opens")?.apart, search("only the menu"), searcher("menu")("only the menus")?.snippet, searcher("x y")("")], [undefined, null, "only the menus", null]);
  const far = "menu " + "word ".repeat(200) + "then slowly again the menu of the day " + "word ".repeat(40);
  assert.match(search(far)!.snippet, /^….*slowly again the menu/, "where they stand closest together");
  assert.deepEqual(wordForWord([{ seq: 1, apart: true }, { seq: 2 }, { seq: 3, apart: true }, { seq: 4 }] as never).map((r) => r.seq), [2, 4, 1, 3]);
});

test("run search caps results, per-run matches and event history truthfully", () => {
  const events = (n: number): FleetEvent[] => Array.from({ length: n }, (_, i) => ({ seq: i + 1, at: i + 1, sessionId: "s1", type: "notice", data: { text: "needle " + i } }));
  const one = fakeStore([{ session: session("s1", "One", 1), events: events(3) }]);
  const capped = searchRuns(one, "needle", { limit: 2 });
  assert.equal(capped.results.length, 2);
  assert.equal(capped.truncated, true);
  const exact = searchRuns(one, "needle", { limit: 3 });
  assert.equal(exact.results.length, 3);
  assert.equal(exact.truncated, false);
  const perRun = searchRuns(one, "needle", { perSessionLimit: 1 });
  assert.equal(perRun.results.length, 1);
  assert.equal(perRun.truncated, true);
  const history = searchRuns(one, "needle 0", { maxEventsPerSession: 2 });
  assert.equal(history.results.length, 0);
  assert.equal(history.truncated, true);
  const recency = searchRuns(one, "needle 2", { maxEventsPerSession: 2 });
  assert.equal(recency.results.length, 1);
  assert.equal(recency.results[0].seq, 3);
});

test("run search enforces global session and event budgets truthfully", () => {
  const entries = Array.from({ length: 5 }, (_, i) => ({
    session: session("s" + i, "Run " + i, 10 - i),
    events: [{ seq: 1, at: 1, sessionId: "s" + i, type: "notice", data: { text: "needle " + i } }],
  }));
  const store = fakeStore(entries);
  const bySessions = searchRuns(store, "needle", { maxSessions: 2 });
  assert.equal(bySessions.sessionsScanned, 2);
  assert.deepEqual(bySessions.results.map((r) => r.sessionId), ["s0", "s1"]);
  assert.equal(bySessions.truncated, true);
  const allSessions = searchRuns(store, "needle", { maxSessions: 5 });
  assert.equal(allSessions.sessionsScanned, 5);
  assert.equal(allSessions.truncated, false);
  const byEvents = searchRuns(store, "needle", { maxTotalEvents: 3 });
  assert.equal(byEvents.eventsScanned, 3);
  assert.equal(byEvents.results.length, 3);
  assert.equal(byEvents.truncated, true);
  const noMatchBudget = searchRuns(store, "absent", { maxTotalEvents: 2 });
  assert.equal(noMatchBudget.results.length, 0);
  assert.equal(noMatchBudget.eventsScanned, 2);
  assert.equal(noMatchBudget.truncated, true);
});

test("run search reports clipping of long or deep content as truncated", () => {
  const shortStore = fakeStore([
    { session: session("short", "Short", 1), events: [{ seq: 1, at: 1, sessionId: "short", type: "notice", data: { text: "needle here" } }] },
  ]);
  const short = searchRuns(shortStore, "needle");
  assert.equal(short.results.length, 1);
  assert.equal(short.truncated, false);

  const longText = "a".repeat(30_000) + "needle";
  const longStore = fakeStore([
    {
      session: session("long", "Long", 1),
      events: [{ seq: 1, at: 1, sessionId: "long", type: "tool.update", data: { tool: { title: "run", rawOutput: { stdout: longText } } } }],
    },
  ]);
  const clipped = searchRuns(longStore, "needle");
  assert.equal(clipped.results.length, 0, "match is past the clip");
  assert.equal(clipped.truncated, true);
  const foundEarly = searchRuns(longStore, "run");
  assert.ok(foundEarly.results.length > 0);
  assert.equal(foundEarly.truncated, true, "clipped content is still reported honestly");

  const manyItems = Array.from({ length: 100 }, (_, i) => ({ text: "item " + i + (i === 99 ? " needle" : "") }));
  const arrayStore = fakeStore([
    {
      session: session("arr", "Arr", 1),
      events: [{ seq: 1, at: 1, sessionId: "arr", type: "tool.update", data: { tool: { title: "arr", content: manyItems } } }],
    },
  ]);
  const arrayRes = searchRuns(arrayStore, "needle");
  assert.equal(arrayRes.results.length, 0);
  assert.equal(arrayRes.truncated, true);

  const deep: Record<string, unknown> = {};
  let cursor = deep;
  for (let i = 0; i < 9; i++) {
    const next: Record<string, unknown> = {};
    cursor["b" + i] = next;
    cursor = next;
  }
  cursor.text = "needle";
  const deepStore = fakeStore([
    {
      session: session("deep", "Deep", 1),
      events: [{ seq: 1, at: 1, sessionId: "deep", type: "tool.update", data: { tool: { title: "deep", rawOutput: deep } } }],
    },
  ]);
  const deepRes = searchRuns(deepStore, "needle");
  assert.equal(deepRes.results.length, 0);
  assert.equal(deepRes.truncated, true);
});

test("run search matches raw receipt keywords but returns plain-proof snippets", () => {
  const receiptText = [
    "fleet-gate-receipt v1",
    "turn t1",
    "started_at 1",
    "ended_at 2",
    "stop end_turn",
    "edit 1 hello.txt edit",
    "check 2 pass 0 node check.mjs",
    "",
  ].join("\n");
  const result = {
    verdict: "VERIFIED",
    summary: "Last check passed after the final edit (exit 0).",
    receiptText,
    edits: [{ at: 1, path: "hello.txt", kind: "edit" }],
    checks: [{ at: 2, passed: true, exitCode: 0, command: "node check.mjs" }],
  };
  const rawPattern = /fleet-gate-receipt|end_turn|started_at|ended_at|\bedit \d+\b|\bcheck \d+\b/;
  const store = fakeStore([
    {
      session: session("s1", "Proof run", 1),
      events: [{ seq: 1, at: 2, sessionId: "s1", type: "gate", data: { result } }],
    },
  ]);
  for (const query of ["end_turn", "edit", "check"]) {
    const res = searchRuns(store, query);
    assert.equal(res.results.length, 1, "query " + query + " still matches the proof");
    assert.equal(res.results[0].kind, "Proof");
    assert.match(res.results[0].snippet, /Last check passed after the final edit|Edited hello\.txt|Checked node check\.mjs/);
    assert.doesNotMatch(res.results[0].snippet, rawPattern, "snippet for " + query + " is plain prose");
  }
  const legacyResult = { verdict: "VERIFIED", summary: "Last check passed after the final edit (exit 0).", receiptText };
  const legacy = fakeStore([
    {
      session: session("s2", "Legacy proof", 1),
      events: [{ seq: 1, at: 2, sessionId: "s2", type: "gate", data: { result: legacyResult } }],
    },
  ]);
  const legacyRes = searchRuns(legacy, "end_turn");
  assert.equal(legacyRes.results.length, 1, "receipt-only stored proof still matches");
  assert.match(legacyRes.results[0].snippet, /Last check passed after the final edit/);
  assert.doesNotMatch(legacyRes.results[0].snippet, rawPattern);
});

test("run search follows a second session when the first is capped", () => {
  const store = fakeStore([
    { session: session("a", "A", 2), events: [{ seq: 1, at: 1, sessionId: "a", type: "notice", data: { text: "needle a1" } }, { seq: 2, at: 2, sessionId: "a", type: "notice", data: { text: "needle a2" } }] },
    { session: session("b", "B", 1), events: [{ seq: 1, at: 1, sessionId: "b", type: "notice", data: { text: "needle b1" } }] },
  ]);
  const res = searchRuns(store, "needle", { perSessionLimit: 1 });
  assert.deepEqual(res.results.map((r) => r.sessionId), ["a", "b"]);
  assert.equal(res.truncated, true);
});

test("a chat in OpenCode is found by its name, however many runs came after it, and its words are not looked for here", () => {
  const entries = Array.from({ length: 150 }, (_, i) => ({ session: session("s" + i, "Run " + i, 1000 + i), events: [] as FleetEvent[] }));
  const chat = { ...session("ses_old", "The garden fence", 1), inOpenCode: true as const };
  let read = false;
  const store = fakeStore([...entries, { session: chat, events: [] }]);
  const found = searchRuns({ ...store, readEvents: (id: string, ...rest: []) => ((read ||= id === "ses_old"), store.readEvents(id, ...rest)) }, "garden fence");
  assert.deepEqual(found.results.map((r) => [r.sessionId, r.kind]), [["ses_old", "Run"]]);
  assert.equal(read, false);
});