// A restore point for a write the engine performs itself is read before the allow response is sent:
// the engine can write or truncate the file the moment it gets the response, so a read after it
// races with the write and can save the empty truncated file or the new bytes.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("the snapshot is taken before the allow response, not after the engine may write", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /before you send the allow response/i);
  assert.match(step2, /never respond first and snapshot after/i);
  assert.match(step2, /truncated empty file/i);
  assert.match(step2, /new bytes/i);
});

test("the reminder beside every message repeats the snapshot-before-allow rule", () => {
  assert.match(REMINDER, /before you send the allow response/i);
  assert.match(REMINDER, /never respond first and snapshot after/i);
  assert.match(REMINDER, /truncate the file/i);
  assert.match(REMINDER, /empty or new bytes/i);
});
