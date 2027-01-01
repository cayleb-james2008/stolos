// Helpers that work on after the answer that sent them out, as OpenCode's do.
import { test } from "node:test";
import assert from "node:assert/strict";
import { reduceEvents } from "../src/lib/run-state.ts";
import { pendingAsks, workingHelpers } from "../src/lib/run-view.ts";
import type { FleetEvent } from "../src/lib/types.ts";

let seq = 0;
const ev = (type: string, data: object = {}): FleetEvent => ({ seq: ++seq, at: seq * 1000, type, data });
const helper = (state: string, more: object = {}) => ev("helper", { id: "h", name: "Cut the hedge", role: "helper", task: "", steps: 0, state, ...more });

test("a helper works on after the answer and stays on the card it set out from", () => {
  const before = [ev("user.message", { text: "Go" }), ev("turn.started", { turnId: "a" }), helper("working", { background: true }), ev("ask", { id: "q", kind: "command", from: "Cut the hedge", background: true, options: [] }), ev("turn.ended", { turnId: "a" })];
  const between = reduceEvents(before);
  assert.equal(workingHelpers(between).length, 1);
  assert.equal(pendingAsks(between).length, 1, "its question still stands");
  const after = reduceEvents([...before, ev("turn.started", { turnId: "b" }), helper("done", { background: true, report: "Cut." }), ev("turn.ended", { turnId: "b" })]);
  const cards = after.items.filter((i) => i.kind === "fleet");
  assert.deepEqual(cards.map((c) => [c.turnId, c.helpers.map((h) => h.state)]), [["a", ["done"]]]);
});

test("any other helper, and any other question, ends with its turn", () => {
  const s = reduceEvents([ev("turn.started", { turnId: "a" }), helper("working"), ev("ask", { id: "q", kind: "command", from: "coordinator", options: [] }), ev("turn.ended", { turnId: "a" })]);
  assert.deepEqual([workingHelpers(s).length, s.helpers.h.state, pendingAsks(s).length], [0, "stopped", 0]);
});

test("a helper heard of after its request was over stands with that request, in one box", () => {
  const s = reduceEvents([ev("turn.started", { turnId: "a" }), helper("working", { background: true, turnId: "a" }), ev("turn.ended", { turnId: "a" }), ev("turn.started", { turnId: "b" }), helper("working", { background: true, turnId: "a", id: "late", name: "Paint the gate" }), helper("done", { background: true, turnId: "a" })]);
  const cards = s.items.filter((i) => i.kind === "fleet");
  assert.deepEqual(cards.map((c) => [c.turnId, c.helpers.map((h) => h.id + " " + h.state)]), [["a", ["h done", "late working"]]]);
});

test("an answer keeps its own time when the next request ends without a word", () => {
  const s = reduceEvents([ev("user.message", { text: "Go" }), ev("turn.started", { turnId: "a" }), ev("message.delta", { role: "agent", messageId: "m", text: "Done." }), ev("turn.ended", { turnId: "a", model: "one" }), ev("turn.started", { turnId: "b" }), ev("turn.ended", { turnId: "b", model: "two", stopReason: "cancelled" })]);
  assert.deepEqual(s.items.flatMap((i) => (i.kind === "agent" ? [i.end?.model] : [])), ["one"]);
});
