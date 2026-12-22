// Which check counts, which one Stolos runs itself, and what happens when a runner is not there.
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip, bad, good, bulk, goodEdit } from "./run-harness.ts";

const brief = (checks: any[]) => checks.filter((c) => c.state !== "running").map((c) => c.by + ":" + c.command + ":" + c.state);

test("a filtered check is run again bare, and that is what he sees", { skip }, async (t) => {
  const f = await fixture(t);
  const typed = "cd " + f.project + " && node --test value.test.js 2>&1 | tail -45";
  const { result } = await f.go({ do: [goodEdit, { sh: typed }] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.deepEqual(brief(f.of("check")), ["stolos:node --test value.test.js:passed"]);
});

test("`cd project && check` counts as the agent's own", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [goodEdit, { sh: "cd " + f.project + " && node --test" }] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.deepEqual(brief(f.of("check")), ["agent:node --test:passed"]);
});

test("the last check the agent ran is the one run again, not a wider earlier one", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [{ sh: "node --test" }, goodEdit, { sh: "node --test value.test.js | tail -3" }] });
  assert.deepEqual(brief(f.of("check")), ["stolos:node --test value.test.js:passed"]);
});

test("a runner that is not installed is not a failed check: the next one is tried", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [goodEdit, { sh: "mocha | tail -3" }] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.deepEqual(brief(f.of("check")), ["stolos:mocha:missing", "stolos:npm test:passed"]);
});

test("when nothing can run the result is UNCHECKED and says why", { skip }, async (t) => {
  const f = await fixture(t);
  f.put("package.json", '{"type":"module"}');
  f.put("value.test.js", "");
  const { result } = await f.go({ do: [goodEdit, { sh: "mocha" }] });
  assert.equal(result.word, "UNCHECKED", result.line);
  assert.equal(result.reason, "Not checked: mocha is not installed here.");
  assert.deepEqual(f.of("check").map((c) => [c.state, c.line]), [["missing", "mocha is not installed here"]]);
});

test("what else a chain did is not done a second time", { skip }, async (t) => {
  const f = await fixture(t);
  f.put("LOG.md", "start\n");
  const { result } = await f.go({ do: [goodEdit, { sh: "sleep 1 && echo line >> LOG.md && node --test" }] });
  assert.equal(f.read("LOG.md"), "start\nline\n");
  assert.equal(result.word, "VERIFIED", result.line);
  assert.deepEqual(brief(f.of("check")), ["stolos:node --test:passed"]);
});

test("a check he said no to is not run by Stolos either, under any name", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.setConfig(f.id, "mode", "ask");
  const answer = async (n: number, choice: string) => f.runs.answer(f.id, (await f.until(() => f.of("ask")[n], "card " + n)).id, choice);
  const turn = f.go({ do: [goodEdit, { sh: "node --test 2>&1 | tail -3" }] });
  await answer(0, "yes");
  await answer(1, "no");
  const { result } = await turn;
  assert.equal(result.word, "UNCHECKED", result.line);
  assert.equal(result.reason, "Not checked: you said no to `node --test 2>&1 | tail -3`.");
  // Later in the same run the project's own check may run again, but never the one he refused.
  await f.runs.setConfig(f.id, "mode", "auto");
  const later = await f.go({ do: [{ write: ["value.js", good + bulk + "export const more = 1;\n"] }] });
  assert.equal(later.result.word, "VERIFIED", later.result.line);
  assert.deepEqual(brief(f.of("check")), ["stolos:npm test:passed"]);
});

test("for documents, pictures and films alone Stolos starts no test suite, but a check the agent chose counts", { skip }, async (t) => {
  const f = await fixture(t);
  f.put("lint.sh", "grep -q good README.md");
  const { result } = await f.go({ do: [{ write: ["README.md", "# good\n"] }, { write: ["shot.PNG", "png"] }, { write: ["film.mp4", "mp4"] }] });
  assert.deepEqual([result.word, result.noCode, result.reason, f.of("check")], ["UNCHECKED", true, "No code changed, so there was nothing to check.", []]);
  const both = await f.go({ do: [{ write: ["README.md", "# good code\n"] }, goodEdit] });
  assert.deepEqual([both.result.word, both.result.noCode], ["VERIFIED", undefined], both.result.line);
  const linted = await f.go({ do: [{ write: ["README.md", "# good, and longer\n"] }, { sh: "bash lint.sh | tail -2" }] });
  assert.equal(linted.result.word, "VERIFIED", linted.result.line);
  assert.deepEqual(brief(f.of("check")), ["stolos:npm test:passed", "stolos:bash lint.sh:passed"]);
});

test("a check that hides its failure behind || true proves nothing", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [{ write: ["value.js", bad] }, { sh: "node --test || true" }], then: [[{ write: ["value.js", good + bulk] }]] });
  assert.equal(f.of("check")[0].by, "stolos");
});

test("the check line comes from the output as it streamed, not fx's cut preview", { skip }, async (t) => {
  const f = await fixture(t);
  const say = (status: string, text: string) => ({ update: { sessionUpdate: "tool_call_update", toolCallId: "c1", status, content: [{ type: "content", content: { type: "text", text } }] } });
  await f.go({ do: [
    { update: { sessionUpdate: "tool_call", toolCallId: "c1", name: "shell", kind: "execute", status: "pending", rawInput: { command: "node --test" } } },
    say("in_progress", "ℹ pass 7\n"), say("in_progress", "ℹ fail 0\n"), say("completed", "... output truncated ..."),
  ] });
  assert.equal(f.of("check")[0].line, "7 tests passed");
});
