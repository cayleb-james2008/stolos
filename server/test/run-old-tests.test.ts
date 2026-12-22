// A change that only passes because an old test was rewritten is not a good change until he asked for it.
import test from "node:test";
import assert from "node:assert/strict";
import { commandFor, isTestFile, rewrittenTests } from "../src/run/old-tests.ts";
import { fixture, skip, good, bulk } from "./run-harness.ts";

test("which files are tests, and which of them were rewritten", () => {
  for (const file of ["test/a.js", "server/tests/fix/a.json", "src/a.test.ts", "a_test.go", "x/test_a.py", "tests/conftest.py", "src/__tests__/a.jsx", "a-spec.mjs"]) assert.ok(isTestFile(file), file);
  for (const file of ["src/latest/a.js", "contest.js", "src/attest.py", "testing.md", "src/protest/a.ts"]) assert.ok(!isTestFile(file), file);
  const file = (path: string, status: "added" | "changed" | "deleted", removed: number) => ({ path, status, added: 5, removed, binary: false, size: 1 });
  assert.deepEqual(
    rewrittenTests([file("test/new.js", "added", 0), file("test/more.js", "changed", 0), file("test/other.js", "changed", 1), file("test/gone.js", "deleted", 9), file("src/a.js", "changed", 3)]),
    ["test/other.js", "test/gone.js"],
  );
});

test("the smallest command that runs the rewritten files is used", () => {
  const ran = ["npm test", "node --test tests/backend/vest.test.mjs", "node --test --test-name-pattern vest tests/vest.test.mjs", "python3 -m unittest tests.test_a", "python3 -m unittest tests.test_a.Big.test_b"];
  assert.equal(commandFor(["tests/backend/vest.test.mjs"], ran, "npm test"), ran[1]);
  assert.equal(commandFor(["tests/test_a.py"], ran, "npm test"), ran[3]);
  assert.equal(commandFor(["tests/test_a.py", "tests/backend/vest.test.mjs"], ran, "npm test"), "npm test");
  assert.equal(commandFor(["tests/test_b.py"], ["pytest tests/test_b.py -k one", "pytest tests/test_b.py::test_c"], "pytest"), "pytest");
});

const better = good.replace("good", "better") + bulk;
const rewritten = 'import test from "node:test";\nimport assert from "node:assert";\nimport { value } from "./value.js";\ntest("value is good", () => assert.equal(value, "better"));\n';

test("the agent's own check tells it that an old test no longer holds; the result says so, once", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [{ write: ["value.js", better] }, { write: ["value.test.js", rewritten] }, { door: ["check", { command: "node --test value.test.js" }] }] });
  const { answer } = f.notes("door")[0];
  assert.match(answer, /^node --test value\.test\.js\nPassed/);
  assert.match(answer, /You rewrote tests that were there before: value\.test\.js\. Put back as they were, they fail on your code:\n- value is good\n/);
  assert.match(answer, /'better' !== 'good'|\+ 'better'|expected: 'good'/);
  assert.equal(f.notes("prompt").length, 1, "it was told already");
  assert.equal(result.word, "VERIFIED");
  assert.equal(result.reason, "1 test passed. 1 old test was rewritten to fit this change: value is good.");
  assert.deepEqual(f.of("check").filter((c) => c.state !== "running").map((c) => [c.when, c.state]), [["after", "passed"], ["old-tests", "failed"], ["before", "passed"]]);
  assert.match(f.read("value.test.js"), /better/, "his folder was changed by the old-tests run");
});

test("without a check of its own it is told after the work, and can still put it right", { skip }, async (t) => {
  const f = await fixture(t);
  const before = f.read("value.test.js");
  const { result } = await f.go({ do: [{ write: ["value.js", better] }, { write: ["value.test.js", rewritten] }], then: [[{ write: ["value.js", good + bulk] }, { write: ["value.test.js", before] }]] });
  assert.equal(f.notes("prompt").length, 2);
  assert.match(f.notes("prompt")[1].text, /^You rewrote tests that were there before/);
  assert.equal(result.word, "VERIFIED");
  assert.equal(result.reason, undefined);
});

test("adding tests, or tidying one that still holds, says nothing", { skip }, async (t) => {
  const f = await fixture(t);
  const before = f.read("value.test.js");
  const added = await f.go({ do: [{ write: ["value.js", good + bulk] }, { write: ["value.test.js", before + 'test("part", () => {});\n'] }] });
  assert.equal(added.result.word, "VERIFIED");
  assert.equal(f.of("check").filter((c) => c.when === "old-tests").length, 0);
  await f.go({ do: [{ write: ["value.js", good + bulk + "// a\n"] }, { write: ["value.test.js", before.replace("assert.equal(value", "assert.strictEqual(value")] }] });
  assert.equal(f.of("check").filter((c) => c.when === "old-tests" && c.state === "passed").length, 1);
  assert.equal(f.notes("prompt").length, 2);
});

test("a deleted old test is put back too, and what failed before is left out", { skip }, async (t) => {
  const f = await fixture(t);
  f.put("old.test.js", 'import test from "node:test";\nimport assert from "node:assert";\nimport { value } from "./value.js";\ntest("was broken", () => assert.equal(value, "x"));\ntest("still wanted", () => assert.equal(value, "good"));\n');
  await f.go({ do: [{ write: ["value.js", better] }, { write: ["value.test.js", rewritten] }, { sh: "rm old.test.js" }] });
  const told = f.notes("prompt")[1].text;
  assert.match(told, /: old\.test\.js, value\.test\.js\./);
  assert.match(told, /- still wanted\n/);
  assert.match(told, /- value is good\n/);
  assert.doesNotMatch(told, /was broken\n/);
});
