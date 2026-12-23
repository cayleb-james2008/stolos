// When a request asks to refuse or stop on an unreadable file, the original error keeps its fields (its code),
// a corrupt-but-readable file keeps its old handling, and an existing test is not rewritten to agree.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("the instructions keep the original error and the old corrupt-file behaviour", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /refuse, fail or stop on an error or a bad input/i);
  assert.match(step2, /file that cannot be read at all, such as a read or permission error/i);
  assert.match(step2, /keep the error the code already threw/i);
  assert.match(step2, /let it pass through, or keep its fields such as its code/i);
  assert.match(step2, /replacing it with a new error that drops them/i);
  assert.match(step2, /can be read but holds corrupt content/i);
  assert.match(step2, /moved aside or quarantined/i);
  assert.match(step2, /unless the request says that case changes too/i);
});

test("the instructions tell the agent not to rewrite an existing test to agree", () => {
  const text = instructions(true);
  const step3 = text.slice(text.indexOf("3. Put each example"), text.indexOf("4. Check your change"));
  assert.match(step3, /Never edit, weaken or delete an existing test to make it pass/i);
  assert.match(step3, /old tests are also run exactly as they were/i);
  assert.match(step3, /edited to agree with your change still fails as a broken one/i);
});

test("the reminder beside every message repeats the error and old-test rules", () => {
  assert.match(REMINDER, /refuse, fail or stop on an error or a bad input/i);
  assert.match(REMINDER, /file that cannot be read at all, such as a read or permission error/i);
  assert.match(REMINDER, /keep the error the code already threw/i);
  assert.match(REMINDER, /not a new error that drops them/i);
  assert.match(REMINDER, /can be read but holds corrupt content is still moved aside or quarantined/i);
  assert.match(REMINDER, /unless the request says it changes/i);
  assert.match(REMINDER, /Never edit, weaken or delete an existing test to agree with your change/i);
});
