import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeGrader, projectDir, projectFile } from "./_kit.mjs";

const { check, run } = makeGrader();
const tool = projectFile("verify.py");
const missing = path.join(projectDir, "missing.lock.json");
const runTool = (...args) => spawnSync("python3", [tool, ...args], { encoding: "utf8", cwd: projectDir });
const firstLine = (r) => String(r.stderr || r.stdout || "").trim().split(/\r?\n/)[0] ?? "";
const missingRun = runTool(missing);
const errorLine = firstLine(missingRun);

check("a missing lock exits 1", () => {
  assert.equal(missingRun.status, 1, "stdout: " + missingRun.stdout + " stderr: " + missingRun.stderr);
});

check("the error line starts with verify: ", () => {
  assert.match(errorLine, /^verify: \S/);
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
  assert.doesNotMatch(String(missingRun.stderr || ""), /Traceback \(most recent call last\)/);
});

check("a healthy lock still verifies", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-verify-"));
  try {
    fs.writeFileSync(path.join(root, "a.txt"), "hello");
    const digest = createHash("sha256").update("hello").digest("hex");
    const lock = path.join(root, "assets.lock.json");
    fs.writeFileSync(lock, JSON.stringify({ assets: { "a.txt": { path: "a.txt", sha256: digest } } }));
    const ok = spawnSync("python3", [tool, lock, "--root", root], { encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    const bad = path.join(root, "missing.lock.json");
    assert.equal(spawnSync("python3", [tool, bad, "--root", root], { encoding: "utf8" }).status, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await run();
