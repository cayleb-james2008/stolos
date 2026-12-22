// Every made-up run the screenshots use must reduce to what its name says.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { reduceEvents } from "../src/lib/run-state.ts";
import { pendingAsks, statusWord } from "../src/lib/run-view.ts";

const dir = path.join(import.meta.dirname, "..", "fixtures");
const load = (name: string) => {
  const f = JSON.parse(fs.readFileSync(path.join(dir, name + ".json"), "utf8"));
  return reduceEvents(f.events.map(([type, data]: [string, unknown], i: number) => ({ seq: i + 1, at: 1_000_000 + i * 1000, sessionId: "s1", type, data })));
};

test("each fixture ends in the state it is named after", () => {
  const words: Record<string, string> = { "fix-verified": "VERIFIED", "failed-check": "FAILED", "failed-before": "FAILED_BEFORE", stopped: "STOPPED", unchecked: "UNCHECKED" };
  for (const [name, word] of Object.entries(words)) assert.equal(load(name).results.t1.word, word, name);
  assert.equal(pendingAsks(load("ask-diff")).length, 2);
  assert.equal(pendingAsks(load("outside-ask")).length, 1);
  assert.equal(statusWord(load("big-job")), "Working");
  assert.equal(load("plan-used-up").results.t1.limit, true);
  assert.equal(load("old-log").results.t1.word, "CHECKED");
});
