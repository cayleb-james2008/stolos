// Fleet pane cleanup: question detection ignores markdown table rows and headings, a working peek
// avoids the finished "Idle on turn" label, and a screenshot caption keeps only its plain name
// without the timestamp or hash. The rules go in the instructions and in the reminder.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("question detection ignores markdown table rows and headings", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /lines are labels and not questions/i);
  assert.match(step2, /markdown table rows or headings with question marks/i);
  assert.match(step2, /ignore those whole lines in question detection/i);
  assert.match(step2, /keep real prose questions working/i);
  assert.match(REMINDER, /lines are labels and not questions/i);
  assert.match(REMINDER, /markdown table rows or headings with \?/i);
  assert.match(REMINDER, /ignore them in question detection/i);
});

test("a working peek avoids the finished Idle on turn label", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /item is still active/i);
  assert.match(step2, /agent still working must not show a finished label such as Idle on turn/i);
  assert.match(step2, /whether the turn has ended, not from whether a tool is running/i);
  assert.match(step2, /keep the finished label for a turn that has ended/i);
  assert.match(REMINDER, /active item must not show a finished label/i);
  assert.match(REMINDER, /working agent must not show Idle on turn/i);
  assert.match(REMINDER, /whether the turn ended, not from a tool running/i);
});

test("a screenshot caption strips the timestamp and hash wherever they sit", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /name made from a file name must lose generated parts/i);
  assert.match(step2, /screenshot caption showing the plain name/i);
  assert.match(step2, /strip the timestamp and hash wherever they sit/i);
  assert.match(step2, /leading shot-<digits>- prefix/i);
  assert.match(step2, /timestamp before or after the words/i);
  assert.match(step2, /do not cut off the words that follow the timestamp/i);
  assert.match(REMINDER, /caption from a file name must show only the plain name/i);
  assert.match(REMINDER, /strip the timestamp and hash wherever they sit/i);
  assert.match(REMINDER, /leading shot-<digits>- prefix/i);
});

test("Code Mode steps name the action instead of setup const lines", () => {
  const text = instructions(true);
  const step2 = text.slice(text.indexOf("2. Find how the code does this today"), text.indexOf("3. Put each example"));
  assert.match(step2, /activity line must name what a Code Mode step does instead of its setup lines/i);
  assert.match(step2, /Search web <query>, Edit file via Code Mode, Run shell command via Code Mode/i);
  assert.match(step2, /read the action call inside the snippet/i);
  assert.match(step2, /ignoring const and other setup lines/i);
  assert.match(REMINDER, /activity line of a Code Mode step must name what the step does instead of its setup const lines/i);
  assert.match(REMINDER, /read the action call in the snippet/i);
});
