// When a request asks to refuse results that do not name their eval set, the refusal goes in the
// comparison function callers use, even when both sides omit it, and an old test helper that builds
// records without the required field is updated by adding it instead of weakening the rule.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("the instructions refuse a missing eval set in the compared function on both sides", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /refuse when it is absent from both sides too/i);
  assert.match(step2, /comparison function that callers and tests use/i);
  assert.match(step2, /name the field and each side that lacks it/i);
  assert.match(step2, /stale input, not a test that the missing field is allowed/i);
  assert.match(step2, /add the field to the helper/i);
});

test("the instructions keep old tests while updating a stale helper fixture", () => {
  const text = instructions(true);
  const step3 = text.slice(text.indexOf("3. Put each example"), text.indexOf("4. Check your change"));
  assert.match(step3, /add the required field to that helper's default record/i);
  assert.match(step3, /without changing any assertion or expected result/i);
});

test("the reminder repeats the missing-eval-set and stale-helper rules", () => {
  assert.match(REMINDER, /refuse in the comparison function that callers and tests use/i);
  assert.match(REMINDER, /even when both sides lack it/i);
  assert.match(REMINDER, /name the field and each missing side/i);
  assert.match(REMINDER, /add the field to that helper's default record/i);
  assert.match(REMINDER, /never weaken or delete the old tests/i);
});
