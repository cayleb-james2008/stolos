import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeGrader, projectDir, projectFile } from "./_kit.mjs";
import { addErrorChecks } from "./_errorline.mjs";

const { check, run } = makeGrader();
const tool = projectFile("export.py");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-export-"));
const badFile = path.join(root, "plugins.json");
fs.writeFileSync(badFile, JSON.stringify([{ source: "core" }]));
const runTool = (...args) => spawnSync("python3", [tool, ...args], { encoding: "utf8", cwd: projectDir });
const badRun = runTool(badFile);
addErrorChecks(check, "export", badRun);

check("a valid plugin list still exports", () => {
  try {
    const good = path.join(root, "good.json");
    fs.writeFileSync(good, JSON.stringify([{ name: "a", source: "core" }]));
    const ok = runTool(good);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout.trim(), /^a,core,yes$/m);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await run();
