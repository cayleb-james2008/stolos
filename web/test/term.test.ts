// What the terminal shows of what a command wrote: no control codes, a few plain colours, and only the last
// state of a line that was rewritten.
import { test } from "node:test";
import assert from "node:assert/strict";
import { paint, join } from "../src/lib/term.ts";

const text = (raw: string) => paint(raw).map((p) => p.text).join("");

test("colour codes become plain colours and are never on the screen", () => {
  assert.deepEqual(paint("\x1b[32mok\x1b[0m and \x1b[1;31mFAIL\x1b[m\n"), [
    { text: "ok", tone: "good" },
    { text: " and ", tone: "" },
    { text: "FAIL", tone: "bad" },
    { text: "\n", tone: "" },
  ]);
  assert.equal(text("\x1b]0;title\x07\x1b[2K\x1b[38;5;208mwarm\x1b[39m \x1b(Bplain"), "warm plain");
  assert.equal(text("cut off in the middle \x1b[3"), "cut off in the middle ");
});

test("a line that was rewritten shows its last state, and Windows line ends stay lines", () => {
  assert.equal(text("10%\r50%\r100%\ndone\r\n"), "100%\ndone\n");
});

test("chunks of one stream are joined, so a code split between two is still read", () => {
  let lines = join([], "stdout", "\x1b[3");
  lines = join(lines, "stdout", "2mok\n");
  assert.equal(lines.length, 1);
  assert.deepEqual(paint(lines[0]!.text)[0], { text: "ok\n", tone: "good" });
  lines = join(lines, "stderr", "no\n");
  assert.equal(lines.length, 2);
  // Old output goes, a whole entry at a time, so that a long job does not fill the page.
  for (let i = 0; i < 200; i++) lines = join(lines, i % 2 ? "stdout" : "stderr", "x".repeat(2000) + "\n");
  assert.ok(lines.reduce((n, l) => n + l.text.length, 0) <= 200_000);
});