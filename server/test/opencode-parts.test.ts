// What one record of OpenCode becomes on the screen of Stolos.
import test from "node:test";
import assert from "node:assert/strict";
import { answered, askId, cardOf, type Waiting } from "../src/opencode/asks.ts";
import { Models } from "../src/opencode/models.ts";
import { chatId, modelKey, modelOf } from "../src/opencode/shapes.ts";
import { lineOf, patchLines, stepsOf } from "../src/opencode/steps.ts";
import { Talk } from "../src/opencode/talk.ts";
import { FakeOpenCode } from "./opencode-kit.ts";
import { toAgent } from "../../opencode/gui/words.ts";

const patch = "Index: a.md\n===\n--- a.md\n+++ a.md\n@@ -1,2 +1,2 @@\n # A\n-old\n+new\n\\ No newline at end of file\n";

test("a script of an agent is the steps it took, and what it changed stands with the step that did", () => {
  const steps = stepsOf({
    type: "tool", id: "c1", name: "execute", time: { created: 1, completed: 2 },
    state: {
      status: "completed", input: { code: "return 1" }, content: [{ type: "text", text: "all good" }],
      metadata: {
        toolCalls: [
          { tool: "shell", status: "completed", input: { command: "ls -la" } }, { tool: "subagent", status: "completed", input: {} },
          { tool: "edit", status: "completed", input: { path: "/home/x/p/a.md" } }, { tool: "chrome-devtools.take_snapshot", status: "error", input: {} },
        ],
        files: [{ file: "a.md", patch, additions: 1, deletions: 1, status: "modified" }],
      },
    },
  });
  assert.deepEqual(steps.map((s) => [s.toolCallId, s.kind, s.status]), [["c1", "execute", "completed"], ["c1.2", "edit", "completed"], ["c1.3", undefined, "failed"]]);
  assert.deepEqual(steps[1]!.diff!.lines, [{ t: "hunk", text: "@@ -1,2 +1,2 @@" }, { t: "ctx", text: "# A" }, { t: "del", text: "old" }, { t: "add", text: "new" }]);
  assert.equal(steps[2]!.title, "Chrome devtools: take snapshot");
  assert.deepEqual(steps.at(-1)!.content, [{ type: "text", text: "all good" }]);
  assert.deepEqual(steps.map((s) => lineOf(s, false)), ["Looked at the files", "Changed a.md", "Chrome devtools: take snapshot"]);
});

test("a step that failed says why, one that runs says so, and questions and helpers are no steps", () => {
  const one = (name: string, state: object) => stepsOf({ type: "tool", id: "c", name, state });
  const [failed] = one("shell", { status: "error", input: { command: "x" }, error: { message: "no such file" } });
  assert.deepEqual([failed!.status, failed!.content], ["failed", [{ type: "text", text: "no such file" }]]);
  assert.equal(lineOf(one("read", { status: "running", input: { path: "/a/b.ts" } })[0]!, true), "Reading b.ts");
  for (const name of ["question", "subagent", "todowrite"]) assert.deepEqual(one(name, { status: "completed", input: {} }), []);
  assert.deepEqual(stepsOf({}).length, 1, "a record it does not know breaks nothing");
  assert.deepEqual(patchLines(patch + patch.replaceAll("a.md", "b.md")).lines.filter((l) => l.t === "hunk").length, 2);
});

test("letters are written once, whether they come one by one or are read back", () => {
  const sent: string[] = [];
  const talk = new Talk("ses", 0, (ev) => ev.type === "message.delta" && sent.push(ev.data.text as string));
  const message = { id: "m1", type: "assistant", time: { created: 1 }, content: [] as unknown[] };
  talk.take([{ id: "u1", type: "user", text: "hi", time: { created: 0 } }, message]);
  talk.words("started", "m1", 0);
  talk.words("delta", "m1", 0, "One ");
  // Read back while it is still being written: the letters that came are not said again.
  talk.take([{ ...message, content: [{ type: "text", text: "One tw" }] }]);
  talk.words("delta", "m1", 0, "two.");
  talk.words("ended", "m1", 0, "One two. Three.");
  talk.take([{ ...message, content: [{ type: "text", text: "One two. Three." }, { type: "text", text: "Next." }], finish: "stop" }]);
  assert.equal(talk.words("delta", "m9", 0, "lost"), false, "words of a message nobody saw begin are read whole");
  assert.equal(sent.join("|"), "One |two.| Three.|Next.");
});

test("work that was stopped before it said a word was stopped, read back later too, and it is said once", () => {
  const sorts: string[] = [];
  const talk = new Talk("ses", 0);
  talk.live((ev) => ["turn.started", "turn.ended", "notice"].includes(ev.type) && sorts.push(ev.type === "turn.ended" ? String(ev.data.stopReason) : ev.type));
  const idle = (id: string, outcome: string, at: number) => ({ id, type: "idle", outcome, time: { created: at } });
  const answer = { id: "a1", type: "assistant", time: { created: 2, completed: 3 }, finish: "stop", content: [{ type: "text", text: "Two helpers are on it." }] };
  talk.take([idle("i0", "interrupted", 0), { id: "u1", type: "user", text: "get help", time: { created: 1 } }, answer, idle("i1", "succeeded", 4), idle("i2", "interrupted", 5)]);
  assert.deepEqual(sorts.splice(0), ["turn.started", "end_turn", "turn.started", "notice", "cancelled"]);
  // Followed live, its end is heard of before it is written down.
  talk.goes({ id: "s1", type: "synthetic", time: { created: 6 } });
  talk.end(7, "cancelled");
  talk.take([idle("i3", "interrupted", 8), idle("i4", "succeeded", 9)]);
  assert.deepEqual(sorts, ["turn.started", "notice", "cancelled"]);
});

test("an open form goes through its questions, leaves out what does not fit, and takes his own words", () => {
  const raw = { id: "f", title: "T", fields: [
    { key: "a", type: "string", title: "A?", custom: false, options: [{ value: "x", label: "The X" }, { value: "y", label: "The Y" }] },
    { key: "b", type: "number", title: "How many?", when: [{ key: "a", op: "eq", value: "y" }] },
    { key: "c", type: "multiselect", title: "Which?", options: [{ value: "1", label: "One" }, { value: "2", label: "Two" }] },
  ] };
  const w: Waiting = { kind: "form", raw, answers: {} };
  assert.deepEqual([askId(w), cardOf(w).options.map((o) => o.label)], ["f:a", ["The X", "The Y"]]);
  assert.throws(() => answered(w, "reply", "something else"), /Pick one/);
  assert.equal(answered(w, "reply", "the x"), null);
  assert.equal(askId(w), "f:c", "the number is only asked after Y");
  assert.deepEqual(answered(w, "reply", "one, and more"), { where: "/form/f/reply", body: { answer: { a: "x", c: ["1", "and more"] } } });
  const may: Waiting = { kind: "permission", raw: { id: "p", action: "webfetch", resources: ["https://x"], save: ["https://x"] }, answers: {} };
  assert.deepEqual([cardOf(may).title, cardOf(may).options.map((o) => o.id)], ["May it open this page?", ["once", "always", "reject"]]);
  const told = (choice: string, text: string) => (answered(may, choice, text) as any).body;
  assert.deepEqual([told("reply", "no, the other page"), told("reject", "the other page")], ["no, the other page", "the other page"].map((words) => ({ decision: "reject", message: toAgent(words, true) })));
  for (const [text, start] of [["yes but the other page", /answered: "yes but the other page"/], ["the other page", /answered neither yes nor no: "the other page"/]] as const) {
    assert.equal(told("reply", text).decision, "reject");
    assert.match(told("reply", text).message, start);
  }
});

test("the picker shows the models he used last first, by name, and only ones that talk", async () => {
  const fake = new FakeOpenCode("/nowhere");
  const service = { call: async (_: string, where: string) => ({ data: where === "model" ? fake.models : [{ id: "plan", name: "My Plan" }] }) };
  const models = new Models(service as any);
  const list = await models.list(["shop/a/small", "gone/model"]);
  assert.deepEqual(list.map((m) => [m.id, m.name]), [["shop/a/small", "Small One · shop"], ["plan/big", "Big One · My Plan"]]);
  assert.deepEqual([models.size("plan/big"), models.size("x/y")], [1000, 0]);
  assert.deepEqual([models.effort("plan/big", "max"), models.effort("plan/big", "huge"), models.effort("not/known", "max")], ["max", undefined, "max"]);
  assert.deepEqual(modelOf("shop/a/small", "low"), { providerID: "shop", id: "a/small", variant: "low" });
  assert.equal(modelKey(modelOf("shop/a/small")), "shop/a/small");
  assert.equal(modelOf("nothing"), null);
});

test("an OpenCode that has no models yet is asked again, not believed for a minute", async () => {
  const fake = new FakeOpenCode("/nowhere"), later = fake.models;
  fake.models = [];
  const models = new Models({ call: async (_: string, where: string) => ({ data: where === "model" ? fake.models : [] }) } as any);
  assert.equal((await models.list([])).length, 0);
  fake.models = later;
  assert.equal((await models.list([])).length, 2);
  fake.models = later.slice(0, 1);
  assert.equal((await models.list([])).length, 2, "what it said is kept for a while");
  models.forget();
  assert.equal((await models.list([])).length, 1);
});

test("ids are made as OpenCode makes them: the newer one sorts first", () => {
  const [old, now] = [chatId(1_798_000_000_000), chatId(1_798_000_000_001)];
  assert.ok(now < old);
  // One the real OpenCode made, and when.
  assert.equal(chatId(1_798_815_272_044).slice(0, 13), "ses_d2e413393ffeddGFfO3MMOK4EN".slice(0, 13));
});