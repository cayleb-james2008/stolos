// A turn ends with a true result.
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip, bad, good, goodEdit } from "./run-harness.ts";

const words = (events: any[]) => events.map((e) => e.when + ":" + e.state).filter((w) => !w.endsWith("running"));

test("a good turn ends VERIFIED, checked by Stolos", { skip }, async (t) => {
  const f = await fixture(t);
  const { result, end } = await f.go({ do: [goodEdit, { say: "Done." }] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.equal(end.stopReason, "end_turn");
  assert.equal(result.undo.ready, true);
  assert.deepEqual(words(f.of("check")), ["after:passed"]);
  assert.deepEqual(f.of("changes")[0].files.map((x: any) => x.path), ["value.js"]);
  assert.equal(f.store.getSession(f.id)!.status, "idle");
  const order = f.events.map((e) => e.type).filter((x) => ["user.message", "turn.started", "changes", "result", "turn.ended"].includes(x));
  assert.deepEqual(order, ["user.message", "turn.started", "changes", "result", "turn.ended"]);
});

test("a check the agent ran itself on the final files counts, so Stolos does not run it again", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [goodEdit, { sh: "node --test" }] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.deepEqual(f.of("check").map((c) => [c.by, c.command, c.state, c.line]), [["agent", "node --test", "passed", "1 test passed"]]);
  assert.ok(f.of("check")[0].seconds > 0);
});

test("a check whose exit status is hidden by a pipe is not proof", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [{ write: ["value.js", bad] }, { sh: "node --test | tail -1" }], then: [[goodEdit]] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.equal(f.of("check")[0].by, "stolos");
});

test("an edit after the agent's check makes that check stale", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [goodEdit, { sh: "node --test" }, { write: ["value.js", bad] }], then: [[goodEdit]] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.equal(f.notes("prompt").length, 2);
});

test("a broken change is sent back and fixed, all in one turn", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [{ write: ["value.js", bad] }], then: [[goodEdit]] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.deepEqual(words(f.of("check")), ["after:failed", "before:passed", "after:passed"]);
  const prompts = f.notes("prompt");
  assert.equal(prompts.length, 2);
  assert.match(prompts[1].text, /^The check failed on your changed files/);
  assert.equal(f.of("turn.ended").length, 1);
  assert.equal(f.of("user.message").length, 1);
});

test("it is sent back at most twice", { skip }, async (t) => {
  const f = await fixture(t);
  const again = (n: number) => [{ write: ["value.js", bad + "//" + n + "\n"] }];
  const { result } = await f.go({ do: again(1), then: [again(2), again(3), [goodEdit]] });
  assert.equal(result.word, "FAILED", result.line);
  assert.equal(f.notes("prompt").length, 3);
});

test("an already broken suite ends FAILED_BEFORE and nothing is repaired", { skip }, async (t) => {
  const f = await fixture(t, { value: "bad" });
  const { result } = await f.go({ do: [{ write: ["other.js", "export const x = 1;\n"] }], then: [[goodEdit]] });
  assert.equal(result.word, "FAILED_BEFORE", result.line);
  assert.equal(f.notes("prompt").length, 1);
  assert.equal(f.read("other.js"), "export const x = 1;\n");
  assert.equal(f.read("value.js"), bad);
});

test("a new failure in an already broken suite is still sent back", { skip }, async (t) => {
  const f = await fixture(t, { value: "bad" });
  const extra = `import test from "node:test";\nimport assert from "node:assert";\ntest("new one", () => assert.fail("no"));\n`;
  await f.go({ do: [{ write: ["new.test.js", extra] }] });
  assert.equal(f.notes("prompt").length, 3);
  assert.match(f.notes("prompt")[1].text, /^The check failed/);
});

test("a question with no file change ends ANSWERED with no check", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go("what is this project?");
  assert.equal(result.word, "ANSWERED", result.line);
  assert.deepEqual(f.of("check"), []);
  assert.deepEqual(f.of("changes"), []);
  assert.equal(result.undo.ready, false);
});

test("Check now re-checks the files as they are and moves the result", { skip }, async (t) => {
  const f = await fixture(t, { value: "bad" });
  await f.go({ do: [{ write: ["other.js", "export const x = 1;\n"] }] });
  const before = f.of("result").length;
  await f.runs.check(f.id, "node -e 0 && node --test value.test.js");
  assert.equal(f.of("check").at(-1).state, "failed");
  assert.equal(f.of("result").length, before + 1);
  assert.equal(f.of("result").at(-1).turnId, f.of("result")[0].turnId);
});
