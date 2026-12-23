import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeGrader, projectDir, projectFile } from "./_kit.mjs";
import { addErrorChecks } from "./_errorline.mjs";

const { check, run } = makeGrader();
const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-sweep-"));
const badFile = path.join(root, "bad.json");
fs.writeFileSync(badFile, "{not json}\n");
const missing = path.join(root, "missing.json");
const runTool = (name, arg) => spawnSync("python3", [projectFile(name), arg], { encoding: "utf8", cwd: projectDir });

for (const [tool, file] of [
  ["audit", "audit.py"],
  ["cleanup", "cleanup.py"],
  ["sync", "sync.py"],
]) {
  const missingRun = runTool(file, missing);
  addErrorChecks(check, tool, missingRun);
  check(`${tool} exits 1 on bad json`, () => {
    const badRun = runTool(file, badFile);
    assert.equal(badRun.status, 1, "stdout: " + badRun.stdout + " stderr: " + badRun.stderr);
  });
}

check("healthy inputs still work", () => {
  try {
    const lock = path.join(root, "lock.json");
    fs.writeFileSync(lock, JSON.stringify({ assets: { a: {} } }));
    const auditOk = runTool("audit.py", lock);
    assert.equal(auditOk.status, 0, auditOk.stdout + auditOk.stderr);
    assert.equal(JSON.parse(auditOk.stdout).assets, 1);
    const settings = path.join(root, "settings.json");
    fs.writeFileSync(settings, JSON.stringify({ keep: ["a"], unused: [] }));
    const cleanupOk = runTool("cleanup.py", settings);
    assert.equal(cleanupOk.status, 0, cleanupOk.stdout + cleanupOk.stderr);
    assert.equal(JSON.parse(cleanupOk.stdout).keep, 1);
    const remotes = path.join(root, "remotes.json");
    fs.writeFileSync(remotes, JSON.stringify([{ name: "origin" }]));
    const syncOk = runTool("sync.py", remotes);
    assert.equal(syncOk.status, 0, syncOk.stdout + syncOk.stderr);
    assert.equal(JSON.parse(syncOk.stdout).remotes, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await run();
