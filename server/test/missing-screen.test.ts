// Test integrity stays enforced while anti-new-screen / anti-research bans are removed.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER, LOOK_NUDGE, LOOK_STOP } from "../src/run/prompt.ts";

test("instructions protect existing tests without banning new screens or files", () => {
  const text = instructions(true);
  assert.match(text, /never edit test or support files/i);
  assert.match(text, /never weaken or delete an existing test/i);
  assert.ok(!/never add a new screen/i.test(text));
  assert.ok(!/change only files that already exist/i.test(text));
});

test("reminder protects existing tests and allows asking when a choice needs the user", () => {
  assert.match(REMINDER, /never weaken or edit existing tests/i);
  assert.match(REMINDER, /mcp_stolos_ask_him/);
  assert.ok(!/never add a new screen/i.test(REMINDER));
  assert.ok(!/do not open docs or web pages/i.test(REMINDER));
});

test("stall steers allow asking via mcp_stolos_ask_him without banning new screens", () => {
  assert.match(LOOK_NUDGE, /mcp_stolos_ask_him/);
  assert.match(LOOK_STOP, /mcp_stolos_ask_him/);
  assert.ok(!/do not build a new screen/i.test(LOOK_NUDGE));
  assert.ok(!/do not build a new screen/i.test(LOOK_STOP));
});
