// The prompt stays small and general: no rule that is only about one replay job, and fixed length limits.
import test from "node:test";
import assert from "node:assert/strict";
import { instructions, REMINDER } from "../src/run/prompt.ts";

test("REMINDER stays under 600 characters", () => {
  assert.ok(REMINDER.length < 600, "REMINDER is " + REMINDER.length + " characters");
});

test("the full instructions stay under 7,000 characters", () => {
  for (const boxed of [true, false]) {
    const full = instructions(boxed, { notes: true, rules: true, servers: ["fleet", "browser", "blender"] });
    assert.ok(full.length < 7000, "instructions(" + boxed + ") is " + full.length + " characters");
  }
});

test("the prompt keeps no rule that is only about one job and no fused rule", () => {
  const text = REMINDER + "\n" + instructions(true, { notes: true, rules: true, servers: ["fleet"] });
  for (const jobOnly of ["thumb 6 raw", "eval_manifest_sha256", "config/gh/hosts.yml", "setup linesasks"]) {
    assert.ok(!text.toLowerCase().includes(jobOnly.toLowerCase()), jobOnly + " is in the prompt");
  }
});
