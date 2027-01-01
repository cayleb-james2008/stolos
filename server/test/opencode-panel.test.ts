// The panel inside OpenCode: what its plain functions make of a run page, of messages and of Stolos's own runs.
import test from "node:test";
import assert from "node:assert/strict";
import { doing, lastCheck, lasted, runPageSession, runsOf, ticksFromMessages, ticksFromRunPage, withRuns } from "../../opencode/gui/parse.ts";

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

test("a check is a program that checks, whatever stands around it; a word like it in a command is none", () => {
  const ran = (command: string, text = "", exit?: number, status = "completed") => ({ type: "assistant", content: [{ type: "tool", name: "shell", state: { status, input: { command }, metadata: exit === undefined ? {} : { exit }, content: [{ text }] } }] });
  const said = (...args: Parameters<typeof ran>) => { const c = lastCheck([ran(...args)]); return c && [c.verdict, c.command, c.detail]; };
  for (const no of ["git add -A && git commit -m \"the checks; npm test passes\"", "grep -n test server | head", "python3 - <<'E'\nnpm test\nE", "cat check.sh", "node build-tests-list.txt", "echo verify", "TZ=UTC date; for f in *.sh; do bash -n $f; done", "rm -r brtest build"]) assert.equal(said(no, "12 passed", 0), null, no);
  assert.deepEqual(said("cd ~/shop && timeout 60 nice -n 12 npm run -s typecheck 2>&1 | tail -3", "", 0), ["ran", "npm run -s typecheck", ""], "the number is that of tail");
  assert.deepEqual(said("cd ~/shop && npm run typecheck", "", 0), ["passed", "npm run typecheck", ""]);
  assert.deepEqual(said("npm test; echo over", "over", 0), ["ran", "npm test", ""]);
  assert.deepEqual(said("(cd \"$WT\" && node --test tests/*.test.mjs) | tail", "ℹ tests 13\nℹ pass 12\nℹ fail 1", 0), ["failed", "node --test tests/*.test.mjs", "1 failed, 12 passed"]);
  assert.deepEqual(said("blood test --release", "ok listed=0 picked=14 passed=14 failed=0 skipped=1", 0), ["passed", "blood test --release", "14 passed"]);
  assert.deepEqual(said("cargo test", "test result: ok. 12 passed; 0 failed; 1 ignored", 0), ["passed", "cargo test", "12 passed"]);
  assert.deepEqual(said("npx vitest run", "\u001b[1mTests\u001b[0m  2 failed | 11 passed (13)", 1), ["failed", "npx vitest run", "2 failed, 11 passed"]);
  assert.deepEqual(said("sh check.sh", "phone layout: 12 passed, 0 failed", 0), ["passed", "sh check.sh", "12 passed"]);
  assert.deepEqual(said("tsc --noEmit", "a.ts(1,1): error", 2), ["failed", "tsc --noEmit", ""]);
  assert.deepEqual(said("npm test", "", undefined, "running"), ["running", "npm test", ""]);
});

test("a check inside a script of an agent: known only when the script told how it went", () => {
  const script = (text: string, ...commands: string[]) => [{ type: "assistant", content: [{ type: "tool", name: "execute", state: { status: "completed", input: { code: "x" }, metadata: { toolCalls: commands.map((command) => ({ tool: "shell", status: "completed", input: { command } })) }, content: [{ text }] } }] }];
  assert.deepEqual(lastCheck(script("[null,\"// The runs\\nimport {\"]", "cat a.ts; npm run -s typecheck 2>&1 | head; npm run -s build | tail -1")), { command: "npm run -s build", verdict: "ran", detail: "" });
  assert.deepEqual(lastCheck(script("{\"exitCode\":0,\"output\":\"ℹ pass 98\\nℹ fail 0\"}", "npm test")), { command: "npm test", verdict: "passed", detail: "98 passed" });
  assert.equal(lastCheck(script("{\"exitCode\":0}", "npm test", "ls"))!.verdict, "ran", "the number may be that of the other command");
});

test("what a helper does is told without the folder it does it in", () => {
  const at = (command: string) => doing([{ type: "assistant", content: [{ type: "tool", name: "shell", state: { input: { command } } }] }]);
  assert.equal(at("cd \"/home/x/my shop\" && npm test"), "Running npm test");
  assert.equal(at("cd /home/x; ls"), "Running ls");
  assert.equal(at("cdrecord x"), "Running cdrecord x");
});