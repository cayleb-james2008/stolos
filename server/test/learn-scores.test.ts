// Learning scores from different models are kept apart: each model has its own numbers and they are never added.
import test from "node:test";
import assert from "node:assert/strict";
// @ts-ignore -- plain script module without types
import { summarize } from "../../scripts/learn-grade.mjs";

const run = (id: string, arm: string, model: string, connection: string, right: boolean) => ({
  jobId: id, arm, rep: 1, model, connection, right,
  passed: right ? 2 : 1, total: 2, corrections: right ? 0 : 1, seconds: 10,
});

test("scores from two models are reported side by side and never added together", () => {
  const record = [
    run("j1", "off", "free-a-free", "opencode-go", false),
    run("j1", "on", "free-a-free", "opencode-go", true),
    run("j2", "off", "other-free", "openrouter", true),
    run("j2", "on", "other-free", "openrouter", false),
  ];
  const summary = summarize(record, 2);
  assert.deepEqual(Object.keys(summary.models).sort(), ["opencode-go/free-a-free", "openrouter/other-free"]);
  const a = summary.models["opencode-go/free-a-free"];
  const b = summary.models["openrouter/other-free"];
  assert.equal(a.off.runs, 1);
  assert.equal(a.on.runs, 1);
  assert.equal(a.on.right, 1);
  assert.equal(b.off.right, 1);
  assert.equal(b.on.right, 0);
  assert.equal(summary.off, undefined, "no single number across models");
  assert.equal(summary.on, undefined, "no single number across models");
  assert.equal(summary.deltaRightPoints, undefined, "no combined gap across models");
});

test("one model keeps the same totals and names its model", () => {
  const record = [
    run("j1", "off", "free-a-free", "opencode-go", false),
    run("j1", "on", "free-a-free", "opencode-go", true),
  ];
  const summary = summarize(record, 1);
  assert.equal(summary.model, "opencode-go/free-a-free");
  assert.equal(summary.off.right, 0);
  assert.equal(summary.on.right, 1);
  assert.equal(summary.deltaRightPoints, 100);
  assert.deepEqual(summary.models["opencode-go/free-a-free"].on, summary.on);
});
