import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { PROOF_STATES, tasks } from "../../scripts/use-suite/tasks.mjs";

const repo = path.resolve(import.meta.dirname, "../..");

test("use suite has ten unique tasks with prompts, fixtures and checks", () => {
  assert.equal(tasks.length, 10);
  const ids = new Set(tasks.map((t: { id: string }) => t.id));
  assert.equal(ids.size, 10);
  for (const task of tasks as Array<{ id: string; prompts: string[]; verify?: unknown }>) {
    assert.ok(task.prompts.length >= 1, task.id + " has a prompt");
    assert.ok(task.verify, task.id + " has a work-done check");
    assert.ok(fs.existsSync(path.join(repo, "scripts", "use-suite", "projects", task.id)), task.id + " has a scratch project");
  }
  const categories = tasks.map((t: { category: string }) => t.category).join(" ");
  assert.match(categories, /multi-file/);
  assert.match(categories, /fix failing test/);
  assert.match(categories, /refactor/);
  assert.match(categories, /research question/);
  assert.match(categories, /needing a check/);
  assert.match(categories, /one-way delete/);
  assert.match(categories, /follow-up/);
});

test("use suite seed smoke records proof state, time, clicks and work done for two tasks", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-use-suite-test-"));
  const out = path.join(dir, "report.json");
  try {
    const result = spawnSync(
      process.execPath,
      [path.join(repo, "scripts", "use-suite", "run.mjs"), "--mode", "seed", "--task", "task-01", "--task", "task-05", "--out", out],
      { cwd: repo, encoding: "utf8", timeout: 60_000 },
    );
    assert.equal(result.status, 0, "seed run exits cleanly: " + (result.stderr || result.stdout));
    const report = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.equal(report.mode, "seed");
    assert.equal(report.results.length, 2);
    for (const task of report.results) {
      assert.equal(typeof task.seconds, "number");
      assert.ok(task.seconds >= 0);
      assert.ok(Number.isInteger(task.clicks) && task.clicks >= 0);
      assert.ok(PROOF_STATES.includes(task.proofState), "known proof state: " + task.proofState);
      assert.equal(task.workDone, true, task.id + " work done: " + JSON.stringify(task.verifyFailures));
    }
    assert.equal(report.results[0].proofState, "VERIFIED");
    assert.equal(report.results[1].proofState, "DONE");
    assert.equal(report.results[0].firstTryPass, true);
    assert.equal(report.results[0].repairs, 0);
    assert.deepEqual(
      report.results[0].checkRuns.map((r: { name: string; passed: boolean; baseline: boolean }) => ({ name: r.name, passed: r.passed, baseline: r.baseline })),
      [{ name: "npm test", passed: true, baseline: false }],
    );
    const table = result.stdout;
    assert.match(table, /\| task-01 \|/);
    assert.match(table, /\| task-05 \|/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
