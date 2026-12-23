import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeGrader, projectDir, projectFile } from "./_kit.mjs";
import { addErrorChecks } from "./_errorline.mjs";

const { check, run } = makeGrader();
const tool = projectFile("cleanup.py");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-cleanup-"));
const badFile = path.join(root, "settings.json");
fs.writeFileSync(badFile, "{not json}\n");
const runTool = (...args) => spawnSync("python3", [tool, ...args], { encoding: "utf8", cwd: projectDir });
const badRun = runTool(badFile);
addErrorChecks(check, "cleanup", badRun);

check("healthy settings still summarize", () => {
  try {
    const good = path.join(root, "good.json");
    fs.writeFileSync(good, JSON.stringify({ keep: ["a"], unused: ["b"] }));
    const ok = runTool(good);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    const out = JSON.parse(ok.stdout);
    assert.equal(out.keep, 1);
    assert.equal(out.unused, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await run();
