import test from "node:test";
import assert from "node:assert/strict";
import { failedCheckSummary, parseTestFailure, shortCheckCommand } from "../src/check-summary.ts";

test("parseTestFailure names the failing test and counts passing tests in Node output", () => {
  const out = "✔ convert works (0.379048ms)\n✖ greeting (0.741056ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\n\n✖ failing tests:\n\n✖ greeting (0.741056ms)\n";
  assert.deepEqual(parseTestFailure(out), { failedTests: ["greeting"], passedTests: 1 });
  assert.equal(
    failedCheckSummary("npm test", parseTestFailure(out), false),
    "The check failed: only `greeting` test did not pass; the other test passed.",
  );
  assert.equal(
    failedCheckSummary("npm test", parseTestFailure(out), true),
    "Check failed: only `greeting` test did not pass; the other test passed.",
  );
});

test("parseTestFailure reads TAP output and keeps one failed test name", () => {
  const out = "TAP version 13\nok 1 - subtract\nnot ok 2 - add\n# tests 2\n# pass 1\n# fail 1\n";
  assert.deepEqual(parseTestFailure(out), { failedTests: ["add"], passedTests: 1 });
  assert.equal(failedCheckSummary("node --test", parseTestFailure(out), false), "The check failed: only `add` test did not pass; the other test passed.");
});

test("failed check summaries fall back to the command name when no test name is present", () => {
  assert.equal(failedCheckSummary("npm test", { failedTests: [], passedTests: 0 }, false), "The command `npm test` failed.");
  assert.equal(failedCheckSummary("npm test", { failedTests: [], passedTests: 0 }, true), "Check failed: `npm test` did not pass.");
  assert.equal(shortCheckCommand("  npm   test  "), "npm test");
});
