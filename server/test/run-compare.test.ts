// Which failures are the change's own, and what the agent is told about them.
import test from "node:test";
import assert from "node:assert/strict";
import { summarize, type CheckRun } from "../src/checks.ts";
import { brokenNow, excerpt } from "../src/run/compare.ts";
import { fixture, skip, bad, good, bulk, goodEdit } from "./run-harness.ts";

const ran = (exit: number, output: string): CheckRun => ({ command: "x", exit, seconds: 1, timedOut: false, missing: false, tail: output, output, summary: summarize(output) });
const suite = (failed: string[], passed = 3) => failed.map((n) => "✖ " + n + " (1.2ms)").join("\n") + "\nℹ pass " + passed + "\nℹ fail " + failed.length + "\n";

test("only what did not fail before is the change's own", () => {
  const after = (output: string) => summarize(output);
  const rows: [string, CheckRun, string, string[] | null][] = [
    ["it passed before", ran(0, suite([])), suite(["a"]), ["a"]],
    ["the same two in another order", ran(1, suite(["a", "b"])), suite(["b", "a"]), null],
    ["one of them is fixed", ran(1, suite(["a", "b"])), suite(["b"]), null],
    ["one more", ran(1, suite(["a"])), suite(["a", "b"]), ["b"]],
    ["another one, the same number", ran(1, suite(["a"])), suite(["b"]), ["b"]],
    ["its test file did not exist before", ran(1, "Could not find 'new.test.js'\n"), suite(["a"]), ["a"]],
    ["nothing is named, more fail", ran(1, "ℹ pass 1\nℹ fail 1\n"), "ℹ pass 1\nℹ fail 2\n", []],
    ["nothing is named or counted", ran(2, "boom\n"), "boom\n", null],
    ["a type error that moved is the same one", ran(2, "a.ts(3,1): error TS2322: Type x\n"), "a.ts(9,4): error TS2322: Type x\n", null],
    ["a new type error", ran(2, "a.ts(3,1): error TS2322: Type x\n"), "a.ts:3:1 - error TS2322: Type x\nb.ts:1:1 - error TS2304: No y\n", ["b.ts error TS2304: No y"]],
  ];
  for (const [name, before, output, want] of rows) assert.deepEqual(brokenNow(before, after(output)), want, name);
});

test("the agent is shown the part of the output about its own failures", () => {
  const noise = "noise\n".repeat(3000);
  const node = suite(["mine", "old"]) + "✖ failing tests:\n\n✖ mine (1ms)\n  AssertionError: 1 != 2\n\n✖ old (1ms)\n  other\n" + noise;
  assert.match(excerpt(node, ["mine"]), /^✖ mine \(1ms\)\n  AssertionError: 1 != 2/);
  const pytest = "_____ test_a _____\nE  assert 1 == 2\n" + noise + "FAILED tests/t.py::test_a - assert\n";
  assert.match(excerpt(pytest, ["tests/t.py::test_a"]), /^_____ test_a _____\nE  assert 1 == 2/);
  assert.equal(excerpt(noise + "the end", []).endsWith("the end"), true);
  assert.ok(excerpt(node, ["mine"]).length <= 6000);
});

test("a long list of old failures is not taken for a new one", { skip }, async (t) => {
  const f = await fixture(t);
  // Shorter messages after the change: the end of the output then holds more names than before.
  f.put("big.test.js", `import test from "node:test";
import fs from "node:fs";
const text = "x".repeat(fs.existsSync("other.js") ? 200 : 900);
for (let i = 0; i < 60; i++) test("old " + i, () => { throw new Error(text); });
`);
  const { result } = await f.go({ do: [{ write: ["other.js", "export const x = 1;\n"] }] });
  assert.equal(f.notes("prompt").length, 1, "it was sent back for failures that were there before");
  assert.equal(result.word, "FAILED_BEFORE", result.line);
  assert.equal(f.of("check")[1].names.length, 20);
  assert.match(f.of("check")[1].line, /^60 of 61 tests failed$/);
});

test("a check the agent asks for says what is new, counts, and is not run again", { skip }, async (t) => {
  const f = await fixture(t);
  f.put("old.test.js", 'import test from "node:test";\ntest("an old one", () => { throw new Error("old"); });\n');
  const { result } = await f.go({ do: [
    { door: ["check", {}] },
    { write: ["value.js", bad] },
    { door: ["check", { command: "node --test 2>&1 | tail -3" }] },
    goodEdit,
    { door: ["check", { command: "node --test value.test.js" }] },
  ] });
  const [first, second, third] = f.notes("door").map((n) => n.answer);
  assert.match(first, /^npm test\nFailed \(exit code 1\) after \d+ s: 1 of 2 tests failed\.\nYou have not changed any file yet[\s\S]*- an old one\nFull output: \/tmp\/checks\/1\.log$/);
  assert.match(second, /^node --test\nFailed[\s\S]*New since your change:\n- value is good\nFailed before your change too; leave these unless they are the job:\n- an old one\nOutput:/);
  assert.match(third, /^node --test value\.test\.js\nPassed after \d+ s: 1 test passed\.\nFull output/);
  assert.equal(result.word, "VERIFIED", result.line);
  assert.deepEqual(f.of("check").filter((c) => c.state !== "running").map((c) => [c.by, c.when, c.state]), [
    ["agent", "after", "failed"], ["agent", "after", "failed"], ["stolos", "before", "failed"], ["agent", "after", "passed"],
  ]);
});

test("a check that cannot run here says what to try instead", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [goodEdit, { door: ["check", { command: "npm run lint" }] }, { door: ["check", { command: "node value.test.js" }] }] });
  const [first, second] = f.notes("door").map((n) => n.answer);
  assert.equal(first, 'Nothing was checked: this project has no "lint" script. Call this tool again with a command that runs here, such as: npm test.');
  assert.match(second, /^node value\.test\.js\nPassed/);
  assert.equal(result.word, "VERIFIED", result.line);
});

test("a narrow check that passes does not cover up a wide one that fails on the same files", { skip }, async (t) => {
  const f = await fixture(t);
  f.put("other.test.js", 'import test from "node:test";\ntest("fine", () => {});\n');
  await f.go({ do: [{ write: ["value.js", bad] }, { door: ["check", { command: "node --test" }] }, { door: ["check", { command: "node --test other.test.js" }] }], then: [[{ write: ["value.js", good + bulk] }]] });
  assert.match(f.notes("prompt")[1]?.text ?? "", /these did not fail on the files from before your change:\n- value is good/);
  assert.equal(f.of("result").at(-1).word, "VERIFIED");
});

test("a test that still fails is not covered up by a smaller check that passes", { skip }, async (t) => {
  const f = await fixture(t, { value: "wrong" });
  const { result } = await f.go({ do: [{ write: ["value.js", 'export const value = "still wrong";\n'] }, { door: ["check", { command: "npm test" }] }, { door: ["check", { command: "node --check value.js" }] }] });
  assert.match(f.notes("door")[0].answer, /If this is what the job is about, it is not done yet\./);
  assert.equal(result.word, "FAILED_BEFORE", result.line);
  assert.equal(result.reason, "`npm test` was failing before this change and still fails: 1 of 1 test failed. What passed: `node --check value.js`.");
});

test("in Ask first the agent's check waits for a yes", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.setConfig(f.id, "mode", "ask");
  const turn = f.go({ do: [{ door: ["check", { command: "node --test" }] }] });
  const ask = await f.until(() => f.of("ask")[0], "the card");
  assert.deepEqual([ask.title, ask.command], ["Run this check?", "node --test"]);
  f.runs.answer(f.id, ask.id, "no");
  await turn;
  assert.equal(f.notes("door")[0].answer, "The user said no, so it did not run.");
  assert.deepEqual(f.of("check"), []);
});
