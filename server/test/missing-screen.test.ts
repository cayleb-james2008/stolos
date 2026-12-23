// A request that names a place the project does not have asks one question or changes existing files;
// it never builds a new screen or edits test/support files to make the change pass.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER, LOOK_NUDGE, LOOK_STOP } from "../src/run/prompt.ts";

test("the instructions forbid building a missing screen and editing test files", () => {
  const text = instructions(true);
  assert.match(text, /does not have/i);
  assert.match(text, /never add a new screen/i);
  assert.match(text, /never edit test or support files/i);
  assert.match(text, /say which files you used/i);
});

test("the reminder beside every message allows asking when the named place is not here", () => {
  assert.match(REMINDER, /does not have/i);
  assert.match(REMINDER, /never add a new screen/i);
  assert.match(REMINDER, /never edit test or support files/i);
  assert.match(REMINDER, /mcp_stolos_ask_him/);
  assert.match(REMINDER, /files that already exist/i);
});

test("the short-look steer allows asking when the named place is not here", () => {
  assert.match(LOOK_NUDGE, /not in the project|not here/i);
  assert.match(LOOK_NUDGE, /ask/i);
  assert.match(LOOK_NUDGE, /do not build a new screen/i);
  assert.match(LOOK_STOP, /not here/i);
  assert.match(LOOK_STOP, /do not build a new screen/i);
});
