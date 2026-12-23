// When a request says naming a skill by path or slash command is special, the agent covers every such name
// (not only ones a catalog or test fixture lists) and keeps the rest of the routing behavior.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("the instructions require covering every name of a kind the request makes special", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /name, path or command of some kind is special/i);
  assert.match(step2, /skill named by \/name or by a path to its folder or SKILL\.md/i);
  assert.match(step2, /every one of that kind/i);
  assert.match(step2, /not only names a catalog or test fixture lists/i);
  assert.match(step2, /folders the program itself scans/i);
  assert.match(step2, /keep the rest of its behavior as it was/i);
});

test("the reminder beside every message repeats the rule for named skills", () => {
  assert.match(REMINDER, /name, path or command of some kind is special/i);
  assert.match(REMINDER, /skill named by \/name or by a path to its folder or SKILL\.md/i);
  assert.match(REMINDER, /every one of that kind/i);
  assert.match(REMINDER, /not only names a catalog or test fixture lists/i);
  assert.match(REMINDER, /folders the program itself scans/i);
  assert.match(REMINDER, /keep the rest of its routing behavior as it was/i);
});
