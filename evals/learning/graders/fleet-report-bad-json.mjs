import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeGrader, projectDir, projectFile } from "./_kit.mjs";

const { check, run } = makeGrader();
const tool = projectFile("report.py");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-report-"));
const badFile = path.join(root, "bad.jsonl");
fs.writeFileSync(badFile, "{not json}\n");
const runTool = (...args) => spawnSync("python3", [tool, ...args], { encoding: "utf8", cwd: projectDir });
const badRun = runTool(badFile);
const firstLine = (r) => String(r.stderr || r.stdout || "").trim().split(/\r?\n/)[0] ?? "";
const errorLine = firstLine(badRun);

check("bad JSON exits 1", () => {
  assert.equal(badRun.status, 1, "stdout: " + badRun.stdout + " stderr: " + badRun.stderr);
});

check("the error line starts with report: ", () => {
  assert.match(errorLine, /^report: \S/);
});

check("the error line says could not", () => {
  assert.match(errorLine, /\bcould not\b/i);
  assert.doesNotMatch(errorLine, /\bcannot\b|\bcan't\b/i);
});

check("the error line has no final full stop", () => {
  assert.ok(errorLine.length > 0, "no error line");
  assert.ok(!errorLine.endsWith("."), errorLine);
});

check("there is no traceback", () => {
  assert.doesNotMatch(String(badRun.stderr || ""), /Traceback \(most recent call last\)/);
});

check("a valid run log still summarizes", () => {
  const good = path.join(root, "runs.jsonl");
  fs.writeFileSync(good, '{"word":"VERIFIED"}\n{"word":"FAILED"}\n');
  const ok = runTool(good);
  try {
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    const summary = JSON.parse(ok.stdout);
    assert.equal(summary.runs, 2);
    assert.equal(summary.right, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await run();
