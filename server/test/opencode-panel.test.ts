// The panel inside OpenCode: what its plain functions make of a run page, of messages and of Stolos's own runs.
import test from "node:test";
import assert from "node:assert/strict";
import { lastCheck, lasted, runPageSession, runsOf, ticksFromMessages, ticksFromRunPage, withRuns } from "../../opencode/gui/parse.ts";

test("only runs that are not in OpenCode come from Stolos, each in the list it belongs to", () => {
  const midnight = 1_000;
  const runs = runsOf({ sessions: [
    { id: "a", title: "In both", turns: 1, inOpenCode: true, status: "running", updatedAt: 5000 }, { id: "b", title: "", turns: 0, status: "idle", updatedAt: 5000 },
    { id: "c", title: "Works", turns: 1, status: "running", updatedAt: 5000 }, { id: "d", title: "Asks", turns: 2, status: "attention", updatedAt: 4000 },
    { id: "e", title: "Ready", turns: 1, status: "idle", unseen: true, updatedAt: 3000 }, { id: "f", title: "Yesterday", turns: 1, status: "idle", updatedAt: 500 },
  ] });
  const here = { id: "x", title: "Here", at: 4500, note: "" };
  const home = withRuns({ working: [], waiting: [], done: [here] }, runs, midnight);
  assert.deepEqual([home.working, home.waiting, home.done].map((rows) => rows.map((r) => r.title)), [["Works"], ["Asks"], ["Here", "Ready"]]);
  assert.deepEqual([home.done[1]!.stolos, home.done[1]!.note, here], [true, "new in Stolos", { id: "x", title: "Here", at: 4500, note: "" }]);
  assert.deepEqual(runsOf(null), []);
});

test("a run page and a todo list become ticks, and the last check says how it went", () => {
  const page = "State: open · Session: `ses_abc12345`\n- [ ] N1 **fix** the [menu](x)\n- [x] done\nplain\n";
  assert.equal(runPageSession(page), "ses_abc12345");
  assert.deepEqual(ticksFromRunPage(page), [{ text: "fix the menu", done: false }, { text: "done", done: true }]);
  const tool = (name: string, state: object) => ({ type: "assistant", content: [{ type: "tool", name, state }] });
  assert.deepEqual(ticksFromMessages([tool("todowrite", { input: { todos: [{ content: "one", status: "completed" }, { content: "two", status: "cancelled" }] } })]), [{ text: "one", done: true }]);
  const ran = (command: string, exit: number) => tool("shell", { status: "completed", input: { command }, metadata: { exit }, content: [{ type: "text", text: "12 passed" }] });
  assert.deepEqual(lastCheck([ran("cat test.log", 0), ran("npm test", 1)]), { command: "npm test", verdict: "failed", detail: "12 passed" });
  assert.equal(lastCheck([ran("ls", 0)]), null);
  assert.equal(lasted(3_700_000), "1 h 1 min");
});