import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEvents, emptyRun, reduceEvents } from "../src/lib/run-state.ts";
import { goal, helperNow, helperTask, liveLine, pendingAsks, statusWord, turnChecks, workingHelpers } from "../src/lib/run-view.ts";
import { changedSoFar, standsNow } from "../src/lib/side-view.ts";
import { duration, stepWords, workSummary } from "../src/lib/tool-text.ts";
import type { FleetEvent } from "../src/lib/types.ts";

let seq = 0;
const ev = (type: string, data: object = {}, at = 1000 + seq * 100): FleetEvent => ({ seq: ++seq, at, type, data });
const tool = (id: string, kind: string, rawInput: object, status = "completed") => ({ toolCallId: id, kind, rawInput, status });
const start = () => [ev("turn.started", { turnId: "t1" }), ev("user.message", { text: "Fix the date bug\nplease" })];
const result = (word: string, extra: object = {}) => ev("result", { turnId: "t1", word, line: "x", source: "rattle", undo: { ready: true }, ...extra });

test("an empty run has no status and nothing to say", () => {
  const s = emptyRun();
  assert.equal(statusWord(s), null);
  assert.equal(liveLine(s), null);
});

test("tool calls between two answers make one work line", () => {
  const s = reduceEvents([
    ...start(),
    ev("tool.call", { tool: tool("a", "read", { path: "src/date.ts" }) }),
    ev("tool.call", { tool: tool("b", "edit", { path: "src/date.ts" }, "in_progress") }),
    ev("tool.update", { tool: tool("b", "edit", { path: "src/date.ts" }) }),
    ev("message.delta", { role: "agent", messageId: "m1", text: "Fixed" }),
    ev("message.delta", { role: "agent", messageId: "m1", text: " it." }),
    ev("tool.call", { tool: tool("c", "execute", { command: "npm test" }, "in_progress") }),
  ]);
  assert.deepEqual(s.items.map((i) => i.kind), ["you", "work", "agent", "work"]);
  assert.equal(s.items[1].kind === "work" && s.items[1].steps.length, 2);
  assert.equal(s.items[2].kind === "agent" && s.items[2].text, "Fixed it.");
  assert.equal(liveLine(s), "Running a check");
  assert.equal(statusWord(s), "Working");
  assert.equal(goal(s), "Fix the date bug");
});

test("the side counts from his words to the last ones, without the time it waited for him, and an open plan is not finished", () => {
  const s = reduceEvents([
    ev("turn.started", { turnId: "t1" }, 1_000), ev("user.message", { text: "Mend both pages" }, 1_000),
    ev("message.delta", { role: "agent", messageId: "m1", text: "Helpers are on it." }, 3_000), ev("turn.ended", { turnId: "t1", stopReason: "end_turn" }, 4_000),
    // A helper comes back, and the agent sums up in a turn of its own.
    ev("turn.started", { turnId: "t2" }, 120_000), ev("message.delta", { role: "agent", messageId: "m2", text: "Both are mended." }, 120_500), ev("turn.ended", { turnId: "t2", stopReason: "end_turn" }, 121_000),
  ]);
  const now = standsNow(s, 200_000);
  assert.deepEqual([now.title.split(" ")[0], now.aside, now.said], ["Finished", "took 2 min", "Both are mended."]);
  assert.equal(standsNow({ ...s, waits: [{ id: "w", from: 5_000, to: 65_000 }] as typeof s.waits }, 200_000).aside, "took 1 min");
  assert.equal(standsNow({ ...s, plan: [{ text: "one", state: "done" }, { text: "two", state: "todo" }] }, 200_000).title.split(" ")[0], "Ended");
});

test("an old run does not open with the engine's start-up warnings", () => {
  const s = reduceEvents([
    ...start(),
    ev("message.delta", { role: "agent", messageId: "w", text: 'skill discovery warning: candidate "/a" was skipped because its link is broken' }),
    ev("message.delta", { role: "agent", messageId: "m1", text: "I'll fix it." }),
  ]);
  assert.deepEqual(s.items.map((i) => (i.kind === "agent" ? i.text : i.kind)), ["you", "I'll fix it."]);
});

test("pictures a tool sent join the work line they came from", () => {
  const s = reduceEvents([
    ...start(),
    ev("tool.call", { tool: tool("a", "other", {}) }),
    ev("tool.pictures", { server: "blender", tool: "look", names: ["000001.png", "000002.png"] }),
    ev("tool.pictures", { server: "blender", tool: "look", names: [] }),
  ]);
  assert.deepEqual(s.items[1].kind === "work" && s.items[1].pictures, ["000001.png", "000002.png"]);
  const none = reduceEvents([...start(), ev("tool.pictures", { names: ["000001.png"] })]);
  assert.equal(none.items.length, 1, "no work line to put it in");
});

test("helpers, plan and hidden tools stay out of the work line", () => {
  const s = reduceEvents([
    ...start(),
    ev("tool.call", { tool: { toolCallId: "s", name: "subagent", status: "in_progress" } }),
    ev("tool.call", { tool: { toolCallId: "p", name: "mcp__stolos__plan", status: "completed" } }),
    ev("plan", { steps: [{ text: "Write tests", state: "doing" }] }),
    ev("helper", { id: "h1", name: "Mara", role: "builder", task: "Write the tests", state: "working" }),
    ev("helper", { id: "h1", name: "Mara", role: "builder", task: "Write the tests", state: "working", doing: "Running npm test" }),
  ]);
  assert.deepEqual(s.items.map((i) => i.kind), ["you", "fleet"]);
  assert.equal(workingHelpers(s)[0].doing, "Running npm test");
  assert.equal(goal(s), "Write tests");
});

test("an ask waits, then settles once and becomes a line", () => {
  const ask = { id: "q1", kind: "outside", from: "main", title: "Push", command: "git push", options: [{ id: "yes", label: "Yes", tone: "primary" }] };
  const waiting = reduceEvents([...start(), ev("ask", ask)]);
  assert.equal(statusWord(waiting), "Needs you");
  assert.equal(pendingAsks(waiting).length, 1);
  const done = applyEvents(waiting, [ev("ask.done", { id: "q1", choice: "yes", by: "you" }), ev("ask.done", { id: "q1", choice: "no", by: "you" })]);
  assert.equal(pendingAsks(done).length, 0);
  assert.equal(done.asks.q1.done?.choice, "yes");
  assert.equal(done.items.filter((i) => i.kind === "answered").length, 1);
  assert.equal(pendingAsks(waiting).length, 1, "the earlier state is untouched");
});

test("checks and the result belong to their turn", () => {
  const check = (when: string, state: string) => ev("check", { id: "c-" + when, turnId: "t1", command: "npm test", state, by: "stolos", when });
  const running = reduceEvents([...start(), check("after", "running")]);
  assert.equal(liveLine(running), "Checking: npm test");
  const done = applyEvents(running, [
    check("after", "passed"),
    check("before", "failed"),
    ev("changes", { turnId: "t1", from: "a", to: "b", files: [{ path: "a.ts", status: "changed", added: 1, removed: 0 }] }),
    result("VERIFIED"),
    ev("turn.ended", { stopReason: "end_turn" }),
  ]);
  assert.equal(statusWord(done), "Done");
  assert.equal(turnChecks(done, "t1").after?.state, "passed");
  assert.equal(turnChecks(done, "t1").before?.state, "failed");
  assert.equal(done.items.at(-1)?.kind, "result");
});

test("an answered turn has no card; undo updates the same card", () => {
  const answered = reduceEvents([...start(), result("ANSWERED"), ev("turn.ended", {})]);
  assert.ok(!answered.items.some((i) => i.kind === "result"));
  const undone = reduceEvents([
    ...start(), result("VERIFIED"), ev("turn.ended", {}),
    result("VERIFIED", { undo: { ready: false, done: { restored: ["a.ts"], kept: [] } } }),
  ]);
  assert.equal(undone.items.filter((i) => i.kind === "result").length, 1);
  assert.deepEqual(undone.results.t1.undo.done?.restored, ["a.ts"]);
});

test("a helper's row says what it is for, or what it does right now", () => {
  const h = { id: "h1", name: "Mara", role: "builder", state: "working" as const, startedAt: 1, steps: 2 };
  const long = { ...h, task: "Slice: discount codes (10 percent and fixed amount). The user's ask, word for word: \"three new things\"" };
  assert.equal(helperTask(long), "discount codes (10 percent and fixed amount)");
  assert.equal(helperNow(long), "discount codes (10 percent and fixed amount), step 2");
  assert.equal(helperNow({ ...long, doing: "Editing src/discount.js" }), "Editing src/discount.js");
  assert.equal(helperTask({ ...h, task: "fix v1.2 of cart.js\nand test it" }), "fix v1.2 of cart.js");
});

test("a turn that a restart ended says so once, on its card", () => {
  const s = reduceEvents([
    ...start(),
    result("STOPPED", { reason: "Stolos restarted before this finished." }),
    ev("turn.ended", { turnId: "t1", stopReason: "connection_lost" }),
  ]);
  assert.deepEqual(s.items.map((i) => i.kind), ["you", "result"]);
  assert.equal(s.results.t1.reason, "Stolos restarted before this finished.");
});

test("stopping leaves nothing looking busy", () => {
  const s = reduceEvents([
    ...start(),
    ev("helper", { id: "h1", name: "Mara", role: "builder", task: "x", state: "working" }),
    ev("ask", { id: "q", kind: "command", from: "main", title: "Run", options: [] }),
    ev("check", { id: "c", turnId: "t1", command: "npm test", state: "running", by: "stolos", when: "after" }),
    ev("turn.ended", { stopReason: "cancelled" }),
  ]);
  assert.equal(statusWord(s), "Stopped");
  assert.equal(workingHelpers(s).length, 0);
  assert.equal(pendingAsks(s).length, 0);
  assert.equal(s.checks[0].state, "failed");
});

test("his message stands there before the server has it, once, and goes when it could not be sent", () => {
  const before = reduceEvents([...start(), result("VERIFIED"), ev("plan", { steps: [{ text: "x", state: "done" }] }), ev("turn.ended", {})]);
  const own = (type: string, data: object = {}): FleetEvent => ({ seq: 0, at: 9000, type, data });
  const said = applyEvents(before, [own("sent", { text: "And the monthly one?", images: [] })]);
  assert.equal(said.running, true);
  assert.equal(liveLine(said), "Thinking");
  assert.equal(said.plan.length, 0, "the plan belonged to the last request");
  const mine = said.items.at(-1)!;
  assert.ok(mine.kind === "you" && mine.sent && mine.text === "And the monthly one?");
  const back = applyEvents(said, [own("unsent")]);
  assert.deepEqual({ ...back, turnStartedAt: 0 }, { ...before, turnStartedAt: 0 }, "all of it is as it was, the plan too");
  const there = applyEvents(said, [ev("user.message", { text: "And the monthly one?" }), ev("turn.started", { turnId: "t2" })]);
  const yours = there.items.filter((i) => i.kind === "you");
  assert.equal(yours.length, 2);
  assert.ok(yours[1].kind === "you" && !yours[1].sent && !yours[1].steer);
  assert.equal(yours[1].id, mine.id, "the same row, so it does not come in twice");
  assert.equal(applyEvents(there, [own("unsent")]).running, true, "the server has it after all: there is nothing to take back");
  const more = applyEvents(there, [ev("user.message", { text: "Use March" })]);
  assert.ok(more.items.at(-1)?.kind === "you" && (more.items.at(-1) as { steer?: boolean }).steer, "what he adds now steers");
});

test("another window of his was faster: this message goes back and the work of the other one goes on", () => {
  const before = reduceEvents([...start(), result("VERIFIED"), ev("turn.ended", {})]);
  const own = (type: string, data: object = {}): FleetEvent => ({ seq: 0, at: 9000, type, data });
  const mine = own("sent", { text: "Mine", images: [] });
  const other = [ev("user.message", { text: "Theirs" }), ev("turn.started", { turnId: "t2" }), ev("plan", { steps: [{ text: "x", state: "doing" }] })];
  // The other one's words come while his are on their way, or are there already when the run is read anew.
  for (const both of [applyEvents(applyEvents(before, [mine]), other), applyEvents(applyEvents(before, other), [mine])]) {
    const yours = both.items.filter((i) => i.kind === "you").slice(1);
    assert.deepEqual(yours.map((i) => [i.text, Boolean(i.sent), Boolean(i.steer)]).sort(), [["Mine", true, false], ["Theirs", false, false]]);
    const back = applyEvents(both, [own("unsent")]);
    assert.deepEqual([back.running, back.plan.length, back.items.filter((i) => i.kind === "you").length], [true, 1, 2]);
  }
});

test("Stop is heard at once, and only while something runs", () => {
  const own = (on: boolean): FleetEvent => ({ seq: 0, at: 9000, type: "stopping", data: { on } });
  const working = reduceEvents([...start(), ev("tool.call", { tool: tool("a", "execute", { command: "npm test" }, "in_progress") })]);
  const stopping = applyEvents(working, [own(true)]);
  assert.equal(liveLine(stopping), "Stopping");
  assert.equal(liveLine(applyEvents(stopping, [own(false)])), "Running a check", "it could not be stopped");
  const over = applyEvents(stopping, [ev("turn.ended", { stopReason: "cancelled" })]);
  assert.equal(liveLine(over), null);
  assert.equal(applyEvents(over, [own(true)]).stopping, false);
  assert.equal(liveLine(applyEvents(over, [ev("user.message", { text: "Go on" }), ev("turn.started", { turnId: "t2" })])), "Thinking");
});

test("a check he asks for later can be stopped too, and is not stopping any more once it is over", () => {
  const own = (on: boolean): FleetEvent => ({ seq: 0, at: 9000, type: "stopping", data: { on } });
  const check = (state: string) => ev("check", { id: "now", turnId: "t1", command: "npm test", state, by: "stolos", when: "after" });
  const stopping = applyEvents(reduceEvents([...start(), result("UNCHECKED"), ev("turn.ended", {}), check("running")]), [own(true)]);
  assert.equal(liveLine(stopping), "Stopping");
  const over = applyEvents(stopping, [check("failed")]);
  assert.deepEqual([over.stopping, liveLine(over)], [false, null]);
});

test("a check he asks for later says that it runs, and is no evidence until it is over", () => {
  const over = reduceEvents([...start(), result("UNCHECKED"), ev("turn.ended", {})]);
  const check = (state: string) => ev("check", { id: "now", turnId: "t1", command: "npm test", state, by: "stolos", when: "after" });
  const running = applyEvents(over, [check("running")]);
  assert.equal(liveLine(running), "Checking: npm test");
  assert.equal(turnChecks(running, "t1").after, null);
  const done = applyEvents(running, [check("passed"), result("VERIFIED")]);
  assert.equal(liveLine(done), null);
  assert.equal(turnChecks(done, "t1").after?.state, "passed");
});

test("a used-up plan is one result card, not a notice as well", () => {
  const line = "OpenCode Go has no allowance left for 5 hours. Pick another model to carry on.";
  const s = reduceEvents([...start(), ev("notice", { text: line, tone: "bad" }), result("STOPPED", { line, limit: true }), ev("turn.ended", { stopReason: "allowance" })]);
  assert.equal(s.results.t1.limit, true);
  assert.equal(s.items.filter((i) => i.kind === "result").length, 1);
  assert.equal(s.items.filter((i) => i.kind === "notice").length, 0);
});

test("why a turn ended is on its result card, once", () => {
  const why = "Session could not be saved: the disk is read-only";
  const later = reduceEvents([...start(), result("STOPPED"), ev("turn.ended", { turnId: "t1", stopReason: "error", error: why })]);
  assert.equal(later.results.t1.reason, why);
  assert.equal(later.items.filter((i) => i.kind === "notice").length, 0);
  const told = reduceEvents([...start(), result("STOPPED", { reason: why }), ev("turn.ended", { turnId: "t1", error: "other" })]);
  assert.equal(told.results.t1.reason, why);
  const bare = reduceEvents([...start(), ev("turn.ended", { turnId: "t1", error: why })]);
  assert.equal(bare.items.filter((i) => i.kind === "notice").length, 1);
});

test("a check that could not run is never evidence, only the reason", () => {
  const missing = { id: "m", turnId: "t1", command: "pytest", state: "missing", line: "pytest is not installed here", by: "stolos", when: "after" };
  const s = reduceEvents([...start(), ev("check", missing), result("UNCHECKED")]);
  assert.equal(turnChecks(s, "t1").after, null);
  assert.equal(turnChecks(s, "t1").missing?.line, "pytest is not installed here");
});

test("unknown events are ignored and old logs still open", () => {
  const s = reduceEvents([
    ...start(),
    ev("done_contract", { done_contract: {} }),
    ev("autonomy.repair", {}),
    ev("permission.request", { requestId: "1" }),
    ev("permission.resolved", { requestId: "1" }),
    ev("toString", {}),
    ev("turn.steered", { text: "also tests" }),
    ev("plan", { entries: [{ content: "Step", status: "completed" }] }),
    ev("gate", { turnId: "t1", result: { verdict: "CHECK_PASSED", source: "rattle", checks: [{ command: "npm test", passed: true }], summary: "Receipt says ok" } }),
    ev("turn.ended", { stopReason: "end_turn" }),
  ]);
  assert.equal(s.results.t1.word, "CHECKED");
  assert.equal(s.results.t1.old, true);
  assert.equal(s.results.t1.oldCommand, "npm test");
  assert.equal(s.results.t1.undo.ready, false);
  assert.equal(pendingAsks(s).length, 0);
  assert.deepEqual(s.plan, [{ text: "Step", state: "done" }]);
  assert.deepEqual(s.items.map((i) => i.kind), ["you", "you", "result"]);
});

test("a line written down is said once, also in an old log that says it again", () => {
  const s = reduceEvents([...start(), ev("noted", { text: "Use TZ=UTC.", where: "harbor.md" }), ev("noted", { text: "Use TZ=UTC.", kept: true }), ev("noted", { text: " " })]);
  assert.deepEqual(s.noted, [{ text: "Use TZ=UTC.", where: "harbor.md" }]);
  assert.deepEqual(s.items.filter((i) => i.kind === "notice").map((i) => i.kind === "notice" && i.text), ["Written down in harbor.md for next time: Use TZ=UTC."]);
});

test("a learned rule is said in its run with what was measured, and nothing more", () => {
  const s = reduceEvents([ev("learned", { id: "r1", text: "Dates are written 31.12.2026.", right: { with: [2, 3], without: [0, 2] }, general: false })]);
  assert.deepEqual(s.items.map((i) => i.kind === "notice" && i.text), ["Learned from your correction: Dates are written 31.12.2026. Right 2 of 3 times with it, 0 of 2 without it."]);
});

test("a learned rule names the model its score came from", () => {
  const s = reduceEvents([ev("learned", { id: "r1", text: "Dates are written 31.12.2026.", right: { with: [2, 3], without: [0, 2] }, model: "free-a-free", general: false })]);
  assert.deepEqual(s.items.map((i) => i.kind === "notice" && i.text), ["Learned from your correction: Dates are written 31.12.2026. Right 2 of 3 times with it, 0 of 2 without it on free-a-free."]);
});

test("skills read by the run are listed once", () => {
  const read = (id: string) => ev("tool.call", { tool: tool(id, "read", { path: "/home/a/.agents/skills/tdd/SKILL.md" }) });
  assert.deepEqual(reduceEvents([...start(), read("a"), read("b")]).skills, ["tdd"]);
});

test("replayed events are applied once, unchanged items keep their identity", () => {
  const events = [...start(), ev("message.delta", { role: "agent", messageId: "a", text: "one" })];
  const s = reduceEvents(events);
  assert.equal(applyEvents(s, events).items.length, s.items.length);
  const next = applyEvents(s, [ev("message.delta", { role: "agent", messageId: "a", text: " two" })]);
  assert.equal(next.items[0], s.items[0]);
  assert.notEqual(next.items[1], s.items[1]);
});

test("5,000 events reduce quickly", () => {
  const events = [...start()];
  for (let i = 0; i < 5000; i++) {
    events.push(i % 50 < 25
      ? ev("message.delta", { role: "agent", messageId: "m" + Math.floor(i / 50), text: "word " })
      : ev("tool.call", { tool: tool("x" + i, "read", { path: "f" + i }) }));
  }
  const t0 = performance.now();
  const s = reduceEvents(events);
  assert.ok(performance.now() - t0 < 150, "took " + (performance.now() - t0));
  assert.ok(s.items.length > 150);
});

test("plain words for work", () => {
  const steps = [
    tool("1", "read", { path: "a" }), tool("2", "read", { path: "b" }), tool("3", "edit", { path: "a" }),
    tool("4", "execute", { command: "npm test" }), tool("5", "execute", { command: "ls" }),
  ];
  assert.equal(workSummary(steps, 38_000), "Read 2 files, changed 1, ran 2 commands, 38\u00a0s");
  assert.equal(workSummary([steps[2]], 0), "Changed 1 file");
  const waits = tool("6", "execute", { command: "rm -r build" }, "in_progress");
  assert.equal(workSummary([...steps, waits], 0, false), "Read 2 files, changed 1, ran 2 commands", "one that waits for his yes has not run");
  assert.equal(workSummary([waits], 5_000, false), "");
  assert.equal(workSummary([waits], 0), "Ran 1 command", "the work was stopped in the middle of it");
  assert.equal(duration(405), "0.4\u00a0s");
  assert.equal(duration(20), "0.1\u00a0s");
  assert.equal(duration(1400), "1\u00a0s");
  assert.deepEqual([duration(73_000), duration(3_900_000)], ["1\u00a0min\u00a013\u00a0s", "1\u00a0h\u00a05\u00a0min"], "no line ever begins with the s");
  assert.equal(stepWords(steps[0], true), "Reading a");
  assert.equal(stepWords(steps[3], false), "Ran npm test");
  assert.equal(stepWords(tool("7", "execute", { command: "cd ~/shop && npm test" }), false), "Ran npm test", "where it ran says nothing to him");
});

test("what he adds stands there at once, waits until it is taken, and stands once after Stop sent it on", () => {
  const own = (type: string, data: object = {}): FleetEvent => ({ seq: 0, at: 9000, type, data });
  const working = reduceEvents([...start(), ev("tool.call", { tool: tool("a", "read", { path: "a" }, "in_progress") })]);
  const yours = (s: ReturnType<typeof emptyRun>) => s.items.flatMap((i) => (i.kind === "you" ? [[i.text.split("\n")[0], Boolean(i.waits)]] : []));
  const said = applyEvents(working, [own("sent", { text: "Cart", images: [], steer: true }), own("sent", { text: "Frost", images: [], steer: true })]);
  assert.deepEqual(yours(said).slice(1), [["Cart", true], ["Frost", true]]);
  assert.equal(said.plan, working.plan, "nothing else changes");
  assert.deepEqual(yours(applyEvents(said, [own("unsent", { text: "Cart" })])).slice(1), [["Frost", true]]);
  const there = applyEvents(said, [ev("turn.steered", { text: "Cart", id: "a1" }), ev("turn.steered", { text: "Frost", id: "a2" })]);
  assert.deepEqual(yours(there).slice(1), [["Cart", true], ["Frost", true]], "once each");
  assert.deepEqual(yours(applyEvents(there, [ev("turn.taken", { ids: ["a1"] })])).slice(1), [["Cart", false], ["Frost", true]]);
  const after = applyEvents(there, [ev("turn.ended", { stopReason: "cancelled" }), ev("user.message", { text: "Cart\n\nFrost", again: ["a1", "a2"] }), ev("turn.started", { turnId: "t2" })]);
  assert.deepEqual(yours(after), [["Fix the date bug", false], ["Cart", false]]);
  // Tools that report late still find their row.
  const late = applyEvents(after, [ev("tool.update", { tool: tool("a", "read", { path: "a" }) })]);
  assert.deepEqual(late.items.map((i) => i.kind), after.items.map((i) => i.kind));
});

test("an old log, which never says what was taken, marks nothing", () => {
  const s = reduceEvents([...start(), ev("turn.steered", { text: "Cart" })]);
  assert.ok(s.items.every((i) => i.kind !== "you" || !i.waits));
});
test("only the newest line about one setting stands, and none when two changes cancel out", () => {
  const line = (text: string) => ev("notice", { text, tone: "info", about: "mode" });
  const said = (events: FleetEvent[]) => reduceEvents(events).items.flatMap((i) => (i.kind === "notice" ? [i.text] : []));
  const before = [...start(), line("Ask first starts next."), line("Whole computer starts next.")];
  assert.deepEqual(said(before), ["Whole computer starts next."]);
  assert.deepEqual(said([...before, line("")]), []);
});

test("sent from here while the server was busy with another one: it stands once, and is taken in", () => {
  const own = (type: string, data: object = {}): FleetEvent => ({ seq: 0, at: 9000, type, data });
  const yours = (s: ReturnType<typeof emptyRun>) => s.items.flatMap((i) => (i.kind === "you" ? [[i.text, Boolean(i.waits)]] : []));
  const s = applyEvents(reduceEvents([...start(), ev("turn.ended", { stopReason: "end_turn" })]), [own("sent", { text: "And the gate", images: [] }), ev("turn.started", { turnId: "t2" }), ev("turn.steered", { text: "And the gate", id: "a1" }), ev("turn.taken", { ids: ["a1"] })]);
  assert.deepEqual(yours(s).map(([text, waits]) => [String(text).split("\n")[0], waits]), [["Fix the date bug", false], ["And the gate", false]]);
});

test("files he sent along stand there by name, and the last check goes to the side", () => {
  const s = reduceEvents([ev("user.message", { text: "read this", files: ["check.sh", 3] }), ev("turn.started", { turnId: "t1" }), ev("last.check", { command: "npm test", verdict: "failed", detail: "1 failed" })]);
  assert.deepEqual(s.items.flatMap((i) => (i.kind === "you" ? [i.files] : [])), [["check.sh"]]);
  assert.deepEqual(s.lastCheck, { command: "npm test", verdict: "failed", detail: "1 failed" });
});

test("what the steps of his last request changed so far: each file once, the newest first, and only what was done", () => {
  const edit = (id: string, path: string, more: object = {}, status = "completed") => ev("tool.call", { tool: { ...tool(id, "edit", { path }, status), diff: { path, additions: 2, deletions: 1, lines: [], truncated: false, ...more } } });
  const s = reduceEvents([
    ...start(),
    edit("a", "before.ts"),
    ev("turn.ended", { turnId: "t1", stopReason: "end_turn" }),
    ev("user.message", { text: "Now the page" }),
    ev("turn.started", { turnId: "t2" }),
    edit("b", "page.html", { created: true }),
    edit("c", "look.css"),
    ev("message.delta", { role: "agent", messageId: "m1", text: "Once more." }),
    edit("d", "page.html"),
    edit("e", "asked.ts", {}, "pending"),
  ]);
  assert.deepEqual(changedSoFar(s).map(({ file: f }) => [f.path, f.status, f.added, f.removed]), [["page.html", "added", 4, 2], ["look.css", "changed", 2, 1]]);
  assert.equal(changedSoFar(s)[0]!.id, s.items.at(-1)!.id, "where it was changed last");
});
