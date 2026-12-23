// When a check's own failed row must stop counting as a failure but another real row still must,
// the answer reports only the named problem rows and never adds a generic status-failed line.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("the instructions say the generic status failure is skipped when a named row explains it", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /a nonzero exit code or generic .*failed \(exit N\).* line is reported only when no named row explains the failure/i);
  assert.match(step2, /when the guard's own row caused the exit, it adds nothing/i);
  assert.match(step2, /when another row is missing beside it, report only that other missing row/i);
});

test("the reminder beside every message repeats the named-row rule", () => {
  assert.match(REMINDER, /report only the named problem rows/i);
  assert.match(REMINDER, /generic failed \(exit N\) line only when no named row explains the failure/i);
  assert.match(REMINDER, /never beside another missing row/i);
});
