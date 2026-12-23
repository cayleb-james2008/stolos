// A request that names no file gets a short look: it changes the most likely file, answers, or asks one question.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER, LOOK_NUDGE, LOOK_STOP } from "../src/run/prompt.ts";
import { namesFile } from "../src/run/look.ts";
import { fixture, skip } from "./run-harness.ts";

test("the agent is told to stop looking and ask after a short look", () => {
  const text = instructions(true);
  assert.match(text, /names no file/i);
  assert.match(text, /stop looking/i);
  assert.match(text, /do not open docs or web pages/i);
  assert.match(text, /mcp_stolos_ask_him/);
  assert.match(text, /within about two minutes/i);
  assert.match(REMINDER, /names no file/i);
  assert.match(REMINDER, /stop looking/i);
  assert.match(REMINDER, /short plan/i);
  assert.match(LOOK_NUDGE, /Stop looking/);
  assert.match(LOOK_STOP, /Stop looking now/);
});

test("a request names a file by its extension or path, not a web address", () => {
  assert.equal(namesFile("Make the header title a little bigger."), false);
  assert.equal(namesFile("see https://example.com/guide for the header"), false);
  assert.equal(namesFile("change text-[15px] in HeaderBar.tsx to 17px"), true);
  assert.equal(namesFile("edit frontend/src/App"), true);
  assert.equal(namesFile("touch the Makefile"), true);
  assert.equal(namesFile("x".repeat(9000)), false);
});

test("a turn that looks and changes nothing is told to stop looking", { skip }, async (t) => {
  const f = await fixture(t, { lookMs: 100 });
  const { result } = await f.go({ do: [{ sleep: 155 }, { say: "Done." }] });
  const steers = f.notes("steer").map((n: any) => String(n.text));
  assert.equal(steers.length, 2, "the two words to stop looking came");
  assert.match(steers[0], /changed nothing\. Stop looking/);
  assert.match(steers[1], /Stop looking now/);
  assert.equal(result.word, "ANSWERED");
});

test("a turn that still changed nothing is stopped before two minutes", { skip }, async (t) => {
  const f = await fixture(t, { lookMs: 100 });
  const { result, end } = await f.go({ do: [{ sleep: 500 }, { say: "Done." }] });
  assert.ok(f.notes("steer").length >= 1, "it was told to stop before the stop");
  assert.equal(result.word, "STOPPED");
  assert.equal(end.stopReason, "cancelled");
  assert.match(f.of("notice").at(-1).text, /found no place.*stopped it/);
});

test("a turn that keeps reporting work is not stopped while it goes on", { skip }, async (t) => {
  const f = await fixture(t, { lookMs: 100 });
  const { result } = await f.go({
    do: [{ sleep: 70 }, { say: "a" }, { sleep: 70 }, { say: "b" }, { sleep: 70 }, { say: "c" }, { sleep: 70 }, { say: "Done." }],
  });
  assert.equal(result.word, "ANSWERED");
  assert.equal(f.of("notice").some((n: any) => /found no place/.test(n.text)), false);
});

test("a slow model that then makes a change is not stopped while it thinks", { skip }, async (t) => {
  const f = await fixture(t, { lookMs: 100 });
  const { result } = await f.go({
    do: [{ sleep: 250 }, { write: ["value.js", "export const value = \"good\";\n"] }, { say: "Done." }],
  });
  assert.equal(result.word, "ANSWERED");
  assert.equal(f.of("notice").some((n: any) => /found no place/.test(n.text)), false);
});

test("a long check is not stopped while it runs", { skip }, async (t) => {
  const f = await fixture(t, { lookMs: 100 });
  const { result } = await f.go({ do: [{ sh: "sleep 0.35" }, { say: "Done." }] });
  assert.equal(result.word, "ANSWERED");
  assert.equal(f.of("notice").some((n: any) => /found no place/.test(n.text)), false);
});

test("a request that names a file is not told to stop looking", { skip }, async (t) => {
  const f = await fixture(t, { lookMs: 100 });
  await f.go({ do: [{ sleep: 300 }, { say: "Done." }], file: "value.js" });
  assert.deepEqual(f.notes("steer"), []);
  assert.equal(f.of("result").at(-1).word, "ANSWERED");
});

test("a change ends the look before the minute is over", { skip }, async (t) => {
  const f = await fixture(t, { lookMs: 100 });
  await f.go({ do: [{ write: ["notes", "x\n"] }, { sleep: 300 }, { say: "Done." }] });
  assert.deepEqual(f.notes("steer"), []);
});

test("a question card, a helper or a plan ends the look", { skip }, async (t) => {
  const f = await fixture(t, { lookMs: 100 });
  await f.go({
    do: [
      // fx runs Stolos's own tools through toolbox; Claude Code reports the name directly.
      { update: { sessionUpdate: "tool_call", toolCallId: "a1", name: "toolbox", kind: "other", rawInput: { action: "run", run: "mcp_stolos_ask_him" }, status: "pending" } },
      { sleep: 300 },
      { say: "Asked." },
    ],
  });
  assert.deepEqual(f.notes("steer"), []);
  const g = await fixture(t, { lookMs: 100 });
  await g.go({ do: [{ update: { sessionUpdate: "plan", entries: [{ content: "Change the header", status: "in_progress" }] } }, { sleep: 300 }, { say: "Planned." }] });
  assert.deepEqual(g.notes("steer"), []);
  const h = await fixture(t, { lookMs: 100 });
  await h.go({ do: [{ update: { sessionUpdate: "tool_call", toolCallId: "b1", name: "subagent", kind: "other", status: "pending" } }, { sleep: 300 }, { say: "Helped." }] });
  assert.deepEqual(h.notes("steer"), []);
});
