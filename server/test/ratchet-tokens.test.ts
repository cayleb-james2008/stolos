// When a request asks to refuse junk in result rows, tokens counts only whole numbers of zero or
// more (a fractional value such as 1.5 is refused), and the reason names tokens and the row.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("the instructions refuse a fractional token count and keep the other field checks", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /tokens[^.]*whole number of zero or more/i);
  assert.match(step2, /fractional[^.]*1\.5/i);
  assert.match(step2, /name tokens and the row/i);
  assert.match(step2, /keep the pass and trial checks as they are/i);
  assert.match(step2, /refuse when it is absent from both sides too/i);
});

test("the reminder repeats the whole-number tokens rule and names tokens and the row", () => {
  assert.match(REMINDER, /tokens[^.]*whole number of zero or more/i);
  assert.match(REMINDER, /fractional[^.]*1\.5/i);
  assert.match(REMINDER, /name tokens and the row/i);
  assert.match(REMINDER, /refuse in the comparison function that callers and tests use/i);
});
