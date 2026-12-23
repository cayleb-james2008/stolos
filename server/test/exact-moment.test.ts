// Where a request says a value must be read or saved at a certain moment, the agent reads the file again there on
// every write path and keeps what the old place did.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("the instructions require acting at the moment the request names, on every write path", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /certain moment/i);
  assert.match(step2, /when its write runs, not when its preview is shown/i);
  assert.match(step2, /read the file again at that moment/i);
  assert.match(step2, /even if the preview already read its bytes/i);
  assert.match(step2, /save those new bytes/i);
  assert.match(step2, /every write path/i);
  assert.match(step2, /every path that used the old place must still do it/i);
  assert.match(step2, /binary bytes kept exactly/i);
  assert.match(step2, /created files removed/i);
  assert.match(step2, /symlink and secret targets refused/i);
});

test("the reminder beside every message repeats the timing and path rule", () => {
  assert.match(REMINDER, /certain moment/i);
  assert.match(REMINDER, /when the write runs, not when its preview is shown/i);
  assert.match(REMINDER, /read the file again at that moment/i);
  assert.match(REMINDER, /even if the preview already read it/i);
  assert.match(REMINDER, /every write path/i);
  assert.match(REMINDER, /old place/i);
  assert.match(REMINDER, /binary bytes kept exactly/i);
  assert.match(REMINDER, /created files removed/i);
  assert.match(REMINDER, /symlink and secret targets refused/i);
});
