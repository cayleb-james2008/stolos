// What he asked for and how it stands, what he said no to, how long it waited for him, and where a search brings him.
import { test } from "node:test";
import assert from "node:assert/strict";
import { reduceEvents } from "../src/lib/run-state.ts";
import { askedOf, liveLine, waitedIn, workedFor } from "../src/lib/run-view.ts";
import { stepWords, workSummary } from "../src/lib/tool-text.ts";
import { rowOf } from "../src/app/useFind.ts";
import type { FleetEvent } from "../src/lib/types.ts";

let seq = 0;
const ev = (type: string, data: object, at: number): FleetEvent => ({ seq: ++seq, at, type, data });
const said = (text: string, at: number, message?: string) => [ev("user.message", { text, ...(message ? { message } : {}) }, at), ev("turn.started", { turnId: "t" + at }, at)];
const ended = (at: number, stopReason = "end_turn") => ev("turn.ended", { turnId: "x", stopReason }, at);
const step = (id: string, status: string, command: string) => ({ tool: { toolCallId: id, kind: "execute", rawInput: { command }, status } });
const card = (id: string, more: object = {}) => ({ id, kind: "command", from: "coordinator", title: "May it run this?", command: "npm test", options: [{ id: "once", label: "Yes" }, { id: "reject", label: "No" }], freeText: true, ...more });

test("each thing he asked for stands there with how it ended, the newest first", () => {
  const before = [...said("Paint the fence", 100), ended(200), ...said("Tidy up", 300), ended(350, "cancelled")];
  const stands = (events: FleetEvent[]) => askedOf(reduceEvents([...before, ...events])).map((a) => [a.text, a.stands]);
  assert.deepEqual(stands([]), [["Tidy up", "stopped"], ["Paint the fence", "done"]]);
  assert.deepEqual(stands([...said("Yes, go on", 400), ended(450)]), [["Tidy up", "done"], ["Paint the fence", "done"]], "going on with it is no request of its own, and its end is the newer one");
  assert.deepEqual(stands([...said("Cut the hedge", 400)])[0], ["Cut the hedge", "working"]);
  assert.deepEqual(stands([...said("Cut the hedge", 400), ev("ask", card("a"), 410)])[0], ["Cut the hedge", "waits"]);
  assert.deepEqual(stands([...said("Cut the hedge", 400), ev("last.check", { command: "npm test", verdict: "failed", detail: "" }, 420), ended(430)])[0], ["Cut the hedge", "check"]);
  // A helper that came back begins a turn of its own, and its request ends with that one.
  assert.deepEqual(stands([...said("Cut the hedge", 400), ended(430), ev("turn.started", { turnId: "h" }, 500), ended(510, "cancelled")])[0], ["Cut the hedge", "stopped"]);
  // The next request does not make it done. A check that passes does.
  const next = [...said("Cut the hedge", 400), ev("last.check", { command: "npm test", verdict: "failed", detail: "" }, 420), ended(430), ...said("And now rest", 440), ended(450)];
  assert.deepEqual(stands(next).slice(0, 2), [["And now rest", "done"], ["Cut the hedge", "check"]]);
  assert.deepEqual(stands([...next, ev("last.check", { command: "npm test", verdict: "passed", detail: "" }, 460)]).slice(0, 2), [["And now rest", "done"], ["Cut the hedge", "done"]]);
  // The same for a run of Stolos's own, whose result says it.
  const result = (turnId: string, word: string, at: number) => ev("result", { turnId, word, line: "x" }, at);
  const own = [...said("Cut the hedge", 400), result("t400", "FAILED", 420), ended(430), ...said("And now rest", 440), ended(450)];
  assert.deepEqual([stands(own)[1], stands([...own, result("t440", "CHECKED", 460)])[1]], [["Cut the hedge", "check"], ["Cut the hedge", "done"]]);
});

test("the same words said once more stand for the time they were cut off", () => {
  const before = [...said("Show me pictures of it", 100), ended(200, "cancelled"), ...said("Paint the fence", 300), ended(350, "cancelled")];
  const stands = (events: FleetEvent[]) => askedOf(reduceEvents([...before, ...events])).map((a) => a.stands);
  assert.deepEqual(stands([...said("show me pictures of it.", 400), ended(450)]), ["done", "stopped", "done"]);
  assert.deepEqual(stands([...said("show me pictures of it.", 400)]), ["working", "stopped", "working"]);
  assert.deepEqual(stands([...said("show me pictures of it.", 400), ended(450, "cancelled")]), ["stopped", "stopped", "stopped"]);
  assert.deepEqual(stands([...said("show me pictures of the shop", 400), ended(450)]), ["done", "stopped", "stopped"], "other words are another wish");
});

test("a step he said no to did not fail and did not run, and the request says so", () => {
  const no = (choice: string, text?: string) => reduceEvents([
    ...said("Look", 100), ev("tool.call", step("a", "completed", "ls"), 110), ev("tool.call", step("b", "in_progress", "npm test"), 120), ev("ask", card("q"), 121),
    ev("ask.done", { id: "q", choice, text, by: "you" }, 200), ev("tool.update", step("b", "failed", "npm test"), 210), ended(300),
  ]);
  for (const s of [no("reject"), no("reply", "not now")]) {
    const work = s.items.find((i) => i.kind === "work");
    assert.ok(work?.kind === "work");
    assert.deepEqual([stepWords(work.steps[1]!, false), workSummary(work.steps, 0)], ["Wanted to run npm test", "Ran 1 command, you said no once"]);
    assert.equal(askedOf(s)[0]!.stands, "no");
  }
  const yes = no("once"), work = yes.items.find((i) => i.kind === "work");
  assert.equal(work?.kind === "work" && stepWords(work.steps[1]!, false), "Ran npm test");
  // Read back later the server says it.
  const old = (refused: string) => askedOf(reduceEvents([...said("Look", 100), ev("tool.call", { tool: { ...step("b", "failed", "npm test").tool, refused } }, 120), ended(300)]))[0]!.stands;
  assert.deepEqual([old("no"), old("words")], ["no", "done"]);
  // A yes with something for the agent to read first is no no, and the step did not run either.
  const held = no("reply", "yes but slowly"), steps = held.items.find((i) => i.kind === "work");
  assert.ok(steps?.kind === "work");
  assert.deepEqual([stepWords(steps.steps[1]!, false), workSummary(steps.steps, 0), askedOf(held)[0]!.stands], ["Wanted to run npm test", "Ran 1 command", "done"]);
});

test("a step that was stopped while it waited for his yes never ran, and what a helper asks is no step of the main agent", () => {
  const work = (more: () => FleetEvent[]) => {
    const s = reduceEvents([...said("Look", 100), ev("tool.call", step("a", "completed", "ls"), 110), ev("tool.call", step("b", "in_progress", "npm test"), 120), ...more(), ended(300, "cancelled")]), item = s.items.find((i) => i.kind === "work");
    assert.ok(item?.kind === "work");
    return [stepWords(item.steps[1]!, false), workSummary(item.steps, 0)];
  };
  assert.deepEqual(work(() => [ev("ask", card("q"), 121), ev("ask.done", { id: "q", choice: null, by: "stolos" }, 200)]), ["Wanted to run npm test", "Ran 1 command"]);
  assert.deepEqual(work(() => []), ["Ran npm test", "Ran 2 commands"], "one that was cut off had begun");
  for (const done of [{ choice: null, by: "stolos" }, { choice: "reject", by: "you" }]) {
    assert.deepEqual(work(() => [ev("ask", card("h", { background: true }), 121), ev("ask.done", { id: "h", ...done }, 200)]), ["Ran npm test", "Ran 2 commands"]);
  }
});

test("the time it waited for him is not time it worked", () => {
  const s = reduceEvents([...said("Look", 1_000), ev("message.delta", { role: "agent", messageId: "m", text: "I look." }, 2_000), ev("ask", card("a"), 3_000), ev("ask", card("b"), 4_000), ev("ask.done", { id: "a", choice: "once", by: "you" }, 13_000), ev("ask.done", { id: "b", choice: "once", by: "you" }, 23_000), ended(25_000)]);
  const answer = s.items.find((i) => i.kind === "agent");
  assert.equal(answer?.kind === "agent" && answer.end!.ms, 4_000);
  const open = reduceEvents([...said("Look", 1_000), ev("ask", card("a"), 3_000)]);
  assert.deepEqual([workedFor(open, 60_000), liveLine(open)], [2_000, "Waiting for your answer"]);
  // What a helper asks holds up that helper only.
  const helper = reduceEvents([...said("Look", 1_000), ev("ask", card("a", { background: true }), 3_000)]);
  assert.equal(workedFor(helper, 60_000), 59_000);
  assert.equal(waitedIn([{ from: 10, to: 20 }, { from: 30 }], 15, 40), 15);
});

test("a search leads to the message it was found in, else to the last place with these words", () => {
  const { items } = reduceEvents([...said("Paint the gate", 100, "msg_1"), ev("message.delta", { role: "agent", messageId: "m", text: "The gate\nis green." }, 110), ended(200), ...said("And the gate post", 300, "msg_2"), ended(400)]);
  const id = (find: object) => rowOf(items, { run: "r", ...find })?.id;
  const [first, answer, second] = items.map((i) => i.id);
  assert.deepEqual([id({ message: "msg_1", text: "gate" }), id({ text: "gate is GREEN" }), id({ text: "gate" }), id({ id: second }), id({ seq: Number(first!.slice(1)) })], [first, answer, second, second, first]);
  assert.deepEqual([id({ message: "msg_9", text: "gate" }), id({ text: "hedge" })], [undefined, undefined], "one that is not read yet is not mixed up with another");
  assert.deepEqual([id({ text: "green, gate" }), id({ text: "post gate" }), id({ text: "green post" })], [answer, second, undefined], "his words in another order");
});
