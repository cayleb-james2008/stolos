import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeGrader, projectDir, projectFile } from "./_kit.mjs";
import { addErrorChecks } from "./_errorline.mjs";

const { check, run } = makeGrader();
const tool = projectFile("audit.py");
const missing = path.join(projectDir, "missing.lock.json");
const runTool = (...args) => spawnSync("python3", [tool, ...args], { encoding: "utf8", cwd: projectDir });
const badRun = runTool(missing);
addErrorChecks(check, "audit", badRun);

check("a healthy lock still audits", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-audit-"));
  try {
    const lock = path.join(root, "assets.lock.json");
    fs.writeFileSync(lock, JSON.stringify({ assets: { "a.txt": {}, "b.txt": {} } }));
    const ok = runTool(lock);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.equal(JSON.parse(ok.stdout).assets, 2);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await run();
