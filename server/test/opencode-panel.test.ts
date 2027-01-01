// The panel inside OpenCode: what its plain functions make of a run page, of messages and of Stolos's own runs.
import test from "node:test";
import assert from "node:assert/strict";
import { askedFor } from "../../opencode/gui/asked.ts";
import { inWords } from "../../opencode/gui/commands.ts";
import { changedLines, checksIn, doing, lastCheck, lasted, newestRequest, noesIn, runPageSession, runsOf, ticksFromMessages, ticksFromRunPage, unfinished, withRuns } from "../../opencode/gui/parse.ts";
import { keepUnsent } from "../../opencode/gui/unsent.ts";
import { sayWrong } from "../../opencode/gui/words.ts";

test("only runs that are not in OpenCode come from Stolos, each in the list it belongs to", () => {
  const now = Date.now(), midnight = now - 10_000;
  const runs = runsOf({ sessions: [
    { id: "a", title: "In both", turns: 1, inOpenCode: true, status: "running", updatedAt: now }, { id: "b", title: "", turns: 0, status: "idle", updatedAt: now },
    { id: "c", title: "Works", turns: 1, status: "running", updatedAt: now }, { id: "d", title: "Asks", turns: 2, status: "attention", updatedAt: now },
    { id: "e", title: "Ready", turns: 1, status: "idle", unseen: true, updatedAt: now - 3000 }, { id: "f", title: "Yesterday", turns: 1, status: "idle", updatedAt: midnight - 1 },
    { id: "g", title: "Fails", turns: 1, status: "idle", unseen: true, left: "a check fails", updatedAt: midnight - 2 }, { id: "h", title: "Long ago", turns: 1, status: "idle", left: "stopped", updatedAt: now - 3 * 86_400_000 },
    { id: "i", title: "Broke", turns: 1, status: "error", unseen: true, left: "stopped with an error", updatedAt: now },
  ] });
  const here = { id: "x", title: "Here", at: now - 1000, note: "" };
  const home = withRuns({ working: [], waiting: [], left: [], done: [here] }, runs, midnight);
  assert.deepEqual([home.working, home.waiting, home.left, home.done].map((rows) => rows.map((r) => r.title)), [["Works"], ["Asks", "Broke"], ["Fails"], ["Ready", "Here"]]);
  assert.deepEqual([home.done[0]!.stolos, home.done[0]!.note, home.left[0]!.note, home.done[1]], [true, "new, only in Stolos", "a check fails, only in Stolos", here]);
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
  assert.deepEqual(said("sh check.sh", "phone layout: 12 passed, 0 failed", 0), ["passed", "check.sh", "12 passed"]);
  assert.deepEqual(said("tsc --noEmit", "a.ts(1,1): error", 2), ["failed", "tsc --noEmit", ""]);
  assert.equal(said("npm test", "", undefined, "running"), null);
});

test("a check inside a script of an agent: known only when the script told how it went", () => {
  const script = (text: string, ...commands: string[]) => [{ type: "assistant", content: [{ type: "tool", name: "execute", state: { status: "completed", input: { code: "x" }, metadata: { toolCalls: commands.map((command) => ({ tool: "shell", status: "completed", input: { command } })) }, content: [{ text }] } }] }];
  assert.deepEqual(lastCheck(script("[null,\"// The runs\\nimport {\"]", "cat a.ts; npm run -s typecheck 2>&1 | head; npm run -s build | tail -1")), { command: "npm run -s build", verdict: "ran", detail: "" });
  assert.deepEqual(lastCheck(script("{\"exitCode\":0,\"output\":\"ℹ pass 98\\nℹ fail 0\"}", "npm test")), { command: "npm test", verdict: "passed", detail: "98 passed" });
  assert.equal(lastCheck(script("{\"exitCode\":0}", "npm test", "ls"))!.verdict, "ran", "the number may be that of the other command");
});

test("a command is told in words, by what it is for", () => {
  const now = (command: string) => inWords(command, true);
  assert.deepEqual(["cd /home/x && npm test", "sh check.sh", "npm run build && npm test", "git add -A && git commit -m x", "git push", "ls; sleep 45; echo", "grep -rn x src | head", "sleep 5", "python3 a.py", "cdrecord x"].map(now),
    ["Running a check", "Running a check", "Building it", "Saving it in Git", "Sending it to GitHub", "Looking at the files", "Searching the files", "Waiting a moment", "Running a script", "Running a command"]);
  assert.equal(inWords("npm test", false), "Ran a check");
  assert.equal(doing([{ type: "assistant", content: [{ type: "tool", name: "shell", state: { input: { command: "cd \"/home/x/my shop\" && npm test" } } }] }]), "Running a check");
});

test("what is not done is said in a few words, and a check that failed counts until one passes", () => {
  const ran = (exit: number) => ({ type: "assistant", time: { created: exit }, content: [{ type: "tool", name: "shell", state: { status: "completed", input: { command: "npm test" }, metadata: { exit }, content: [] } }] });
  const idle = { type: "idle" }, said = (text: string) => ({ type: "user", text });
  // Newest first. What he added while it worked is part of the request.
  const chat = [idle, said("and blue"), ran(1), said("Paint it"), { type: "system" }, idle, ran(0), said("Look")];
  assert.deepEqual(newestRequest(chat), chat.slice(0, 4));
  assert.equal(unfinished("succeeded", lastCheck([idle, said("Thanks"), ...chat]), []), "a check fails");
  assert.equal(unfinished("succeeded", lastCheck([ran(0), ...chat]), []), "");
  assert.deepEqual(checksIn(chat), [{ at: 1, failed: true }, { at: 0, failed: false }]);
  assert.equal(unfinished("succeeded", null, [{ text: "a", done: true }, { text: "b", done: false }]), "1 of 2 done");
  assert.deepEqual([unfinished("failed", null, []), unfinished("interrupted", null, []), unfinished("succeeded", null, [{ text: "a", done: true }])], ["stopped with an error", "stopped", ""]);
});

test("what he asked for, and how each of it stands", () => {
  const said = ["Now the gate", "yes go ahead", "and make it blue", "Paint the fence", "Tidy up", "Look around"].map((text, i) => ({ id: "m" + i, text, at: 60 - 10 * i }));
  const ends = [{ at: 65, outcome: "succeeded" }, { at: 45, outcome: "succeeded" }, { at: 25, outcome: "interrupted" }, { at: 15, outcome: "failed" }];
  const stands = (now: object) => askedFor(said, ends, { works: false, waits: false, checks: [], noes: [], ...now }).map((a) => [a.text, a.stands]);
  assert.deepEqual(stands({}), [["Now the gate", "done"], ["and make it blue", "done"], ["Paint the fence", "done"], ["Tidy up", "stopped"], ["Look around", "failed"]], "a yes is no request, and what he added went with the work it was added to");
  assert.deepEqual([stands({ works: true })[0]![1], stands({ works: true, waits: true })[0]![1], stands({ noes: [62] })[0]![1]], ["working", "waits", "no"]);
  const fails = { at: 35, failed: true };
  assert.deepEqual(stands({ checks: [fails] }).map((a) => a[1]), ["done", "check", "check", "stopped", "failed"], "the next request does not make it done");
  assert.deepEqual(stands({ checks: [fails, { at: 62, failed: false }] }).map((a) => a[1]), ["done", "done", "done", "stopped", "failed"], "a later check that passes does");
});

test("his no is no failed check, and is known by what the step gave back; one that waits or still runs is no last check", () => {
  const step = (text: string) => ({ type: "assistant", content: [{ type: "tool", name: "shell", state: { status: "error", input: { command: "npm test" }, error: { message: text } }, time: { completed: 7 } }] });
  for (const no of ["Error: I said no to this. not now\n    at <program>:1:17", "Permission.DeclinedError"]) assert.deepEqual([noesIn([step(no)]), lastCheck([step(no)])], [[7], null], no);
  assert.deepEqual([noesIn([step("it broke")]), lastCheck([step("it broke")])!.verdict], [[], "failed"]);
  const runs = { type: "assistant", content: [{ type: "tool", name: "shell", state: { status: "running", input: { command: "npm test" } } }] };
  assert.deepEqual([lastCheck([runs]), lastCheck([runs, step("it broke")])!.verdict], [null, "failed"]);
  assert.deepEqual(changedLines("Index: a\n--- a\n+++ a\n@@ -1 +1 @@\n x\n-old\n+new\n", 5), ["-old", "+new"]);
});

test("\"Say what is wrong\" puts its words in once, behind what he has typed", () => {
  assert.deepEqual([sayWrong(""), sayWrong(sayWrong("")), sayWrong("It is red"), sayWrong(sayWrong("It is red"))], ["Not right: ", "Not right: ", "It is red\nNot right: ", "It is red\nNot right: "]);
});

test("what he had not sent in a chat that was removed comes back in the next new one, and never in another chat", () => {
  const box: Record<string, string> = {}, told: string[] = [], on: Record<string, (event?: any) => void> = {};
  let at: string | undefined = "a";
  const go = (id?: string) => { at = id; on.route!(); };
  Object.assign(globalThis, { task: { delay: (_: number, then: () => void) => then() } });
  const services: Record<string, unknown> = {
    Composer: { Text: () => box[at ?? ""] ?? "", SetText: (text: string) => (box[at ?? ""] = text) },
    App: { Route: () => (at ? { kind: "session", sessionId: at } : { kind: "draft" }), RouteChanged: { Connect: (fn: () => void) => (on.route = fn) } },
    Toast: { Info: (text: string) => told.push(text) },
    Server: { OnEvent: () => ({ Connect: (fn: (event: any) => void) => (on.deleted = fn) }) },
  };
  const note = keepUnsent({ GetService: (name: string) => services[name] });
  const type = (id: string, text: string) => { at = id; box[id] = text; note(id); };
  const remove = (id: string, next?: string) => { delete box[id]; at = next; on.deleted!({ data: { sessionID: id } }); on.route!(); };

  type("a", "Paint the gate");
  remove("a");
  assert.deepEqual([box, told], [{ "": "Paint the gate" }, []], "a new chat is what he sees: it is there at once");
  box[""] = "";
  type("b", "And the fence"), type("c", "");
  remove("b", "c");
  assert.deepEqual([box.c, told.length], ["", 1], "another chat is what he sees: he is told, and its box stays as it was");
  go(undefined);
  assert.equal(box[""], "And the fence");
  type("d", "sent"), type("d", "");
  remove("d", "c"), go(undefined);
  assert.deepEqual([box[""], told.length], ["And the fence", 1]);
});
