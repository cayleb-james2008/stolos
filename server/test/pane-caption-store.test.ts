// When a pane builds a value such as a screenshot caption in its own server-side store, the agent
// fixes that store and makes the value right in the prebuilt bundle too, instead of stopping at a
// frontend source file the running pane does not use.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("the instructions fix the pane's own store and the built bundle for a caption", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /store of the project that .*builds the pane snapshot/i);
  assert.match(step2, /fix that store and every other place that builds the value/i);
  assert.match(step2, /not only a frontend source file/i);
  assert.match(step2, /make the value right in the built bundle too/i);
  assert.match(step2, /do not rely on a rebuilt bundle you cannot make/i);
});

test("the reminder repeats the store and built-bundle rules", () => {
  assert.match(REMINDER, /store of the project that .*builds the pane snapshot/i);
  assert.match(REMINDER, /fix that store and every other place that builds the value/i);
  assert.match(REMINDER, /not only a frontend source file/i);
  assert.match(REMINDER, /make the value right in the built bundle too/i);
  assert.match(REMINDER, /do not rely on a rebuilt bundle you cannot make/i);
});
