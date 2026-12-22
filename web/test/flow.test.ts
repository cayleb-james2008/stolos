import { test } from "node:test";
import assert from "node:assert/strict";
import { written } from "../src/lib/flow.ts";
import { relax, type Spring } from "../src/lib/spring.ts";

const REPLY = [
  "The report counted **Sunday as day one** of the *next* week, see [the note](docs/week.md) and https://example.com/a_b_c.",
  "## What changed",
  "1. `startOfWeek` counts back from Monday\n2. ~~The old helper~~ stays as it is\n- a line with 2 * 3 * 4 and snake_case_names in it",
  "| Day | Before | After |\n| --- | --- | --- |\n| Sunday | 1 | **7** |\n| Monday | 2 | 1 |",
  "```ts\nconst back = (day + 6) % 7; // **not bold**\n```",
  "> Nothing else reads `week.ts`, so no other page changes.",
  "It __really ends__ here, in _one_ line.",
].join("\n\n");

/** What a reader sees of it: the marks that shape words are no words. */
const seen = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*~`_|#>-]/g, "").replace(/\s+/g, " ").trim();
const outsideCode = (text: string) => text.split("```").filter((_, i) => i % 2 === 0).join("\n");

test("the whole reply is shown as it is once its end is reached", () => {
  assert.equal(written(REPLY, REPLY.length), REPLY);
  assert.equal(written(REPLY, REPLY.length + 5), REPLY);
  assert.equal(written("", 0), "");
});

test("at every place: no mark without its end, no half link, no half table row, no word cut", () => {
  let before = "";
  for (let place = 0; place <= REPLY.length; place++) {
    const shown = written(REPLY, place);
    const text = outsideCode(shown);
    const where = "at " + place + ": " + JSON.stringify(shown.slice(-60));
    for (const mark of ["**", "~~", "__", "`"]) assert.equal((text.split(mark).length - 1) % 2, 0, mark + " " + where);
    assert.doesNotMatch(text, /\[[^\]]*$|\]\([^)]*$/, "link " + where);
    for (const row of text.split("\n").filter((l) => l.startsWith("|"))) assert.match(row, /\|$/, "row " + where);
    assert.doesNotMatch(shown, /(^|\n)\s*(#{1,6}|[-*>]|\d+\.?)$/, "a lone mark " + where);
    const now = seen(shown);
    assert.ok(now.length >= before.length - 1, "what was read is still there " + where + " before " + JSON.stringify(before.slice(-30)));
    const last = /[\p{L}\d]+$/u.exec(now)?.[0];
    if (last) assert.match(seen(REPLY), new RegExp("(^|[^\\p{L}\\d])" + last + "([^\\p{L}\\d]|$)", "u"), "whole words " + where);
    before = now;
  }
});

test("a bold phrase is bold from its first word on, even while its end is still on the way", () => {
  assert.equal(written("Now **the one place", 11), "Now **the**");
  assert.equal(written("Now **the one place** is", 11), "Now **the**");
  assert.equal(written("Now **the", 5), "Now ");
  assert.equal(written("Now __the one place", 11), "Now __the__");
  assert.equal(written("**Run `npm test` first**", 11), "**Run `npm`**", "code in it is code from its first word on, too");
});

test("underscores inside a word are part of it", () => {
  for (const text of ["the __snake_case__ value", "__a_b__ done", "__Run `npm_config` first__ then", "_one_name here_ and on", "a __dunder_method__."]) {
    for (let place = 0; place <= text.length; place++) {
      const shown = written(text, place);
      const marks = shown.replace(/(?<=[a-z])_(?=[a-z])/g, "").match(/_+/g) ?? [];
      assert.ok(marks.length % 2 === 0 && marks.every((m) => m.length <= 2), JSON.stringify(shown));
    }
  }
});

test("a mark inside another one has its end put to it too", () => {
  for (const text of ["**a __b c__ d** e", "*__a b__* c", "~~__a b__~~ c", "__a **b c** d__ e", "**a `b c` d** e", "a **b *c d* e** f", "***a b*** c", "**[a b](c)** d", "**a `b c` d e** f", "**a [b c](d) e f** g", "[a *b* c](d) e", "`[` a b"]) {
    for (let place = 0; place < text.length; place++) {
      // Its end is known already, or still on its way.
      for (const from of [text, text.slice(0, place + 1)]) {
        const shown = written(from, place);
        for (const mark of ["_", "*", "~", "`"]) assert.equal((shown.split(mark).length - 1) % 2, 0, JSON.stringify([from, place, shown]));
        assert.doesNotMatch(shown.replace(/`[^`]*`/g, ""), /\[[^\]]*$|\]\([^)]*$/, JSON.stringify([from, place, shown]));
      }
    }
  }
  assert.equal(written("**a __b c__ d** e", 7), "**a __b__**");
  assert.equal(written("a **b *c d* e** f", 9), "a **b *c***");
  assert.equal(written("**Run `npm test` first and", 22), "**Run `npm test` first**");
  assert.equal(written("a *" + "b ".repeat(100) + "`c d` e", 206), "a *" + "b ".repeat(100) + "`c`", "so long without an end it is only a sign");
});

test("a table shows whole rows, and none before the line under its head", () => {
  const table = "Look:\n\n| A | B |\n| --- | --- |\n| one | two |\n| three | fo";
  assert.equal(written(table, 12), "Look:\n\n");
  assert.equal(written(table, table.indexOf("| one") + 4), "Look:\n\n| A | B |\n| --- | --- |\n");
  assert.equal(written(table, table.length - 2), "Look:\n\n| A | B |\n| --- | --- |\n| one | two |\n");
});

test("inside a block of code every sign is itself", () => {
  const code = "```sh\nls **/*.ts | head\n```\n";
  assert.equal(written(code, code.indexOf("| head") + 1), "```sh\nls **/*.ts |");
});

test("a long run without spaces is not held back until its end", () => {
  assert.equal(written("see " + "x".repeat(400), 200).length, 200);
});

const run = (perSecond: number, seconds: number, floor = 0): Spring => {
  const s: Spring = { x: 300, v: 0 };
  for (let i = 0; i < perSecond * seconds; i++) relax(s, 1 / perSecond, 18, floor);
  return s;
};

test("what glides looks the same at 60 and at 200 frames a second, and never goes past its place", () => {
  for (const at of [0.05, 0.1, 0.2]) assert.ok(Math.abs(run(60, at).x - run(200, at).x) < 0.01, "after " + at + " s");
  const s: Spring = { x: 300, v: 0 };
  let last = 300;
  for (let i = 0; i < 200; i++) {
    relax(s, 1 / 200, 18, 50);
    assert.ok(s.x <= last && s.x >= 0, "at " + i + ": " + s.x);
    last = s.x;
  }
  assert.ok(last < 0.5);
});

test("with a least speed the last pixels do not crawl", () => {
  const until = (floor: number) => {
    const s: Spring = { x: 25, v: 0 };
    let frames = 0;
    while (Math.abs(s.x) >= 0.5 && frames < 1000) (relax(s, 1 / 200, 18, floor), frames++);
    return frames;
  };
  assert.ok(until(50) < until(0), until(50) + " frames against " + until(0));
});

test("more to go on the way is taken along without a jerk", () => {
  const s: Spring = { x: 25, v: 0 };
  let speed = 0;
  let jump = 0;
  for (let i = 0; i < 100; i++) {
    if (i === 20) s.x += 25;
    const before = s.x;
    relax(s, 1 / 200, 18, 50);
    const now = before - s.x;
    jump = Math.max(jump, Math.abs(now - speed));
    speed = now;
  }
  assert.ok(jump < 0.6, "largest change of speed in one frame: " + jump.toFixed(2) + " px");
});