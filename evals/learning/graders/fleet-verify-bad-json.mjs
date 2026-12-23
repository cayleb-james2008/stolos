import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeGrader, projectDir, projectFile } from "./_kit.mjs";
import { addErrorChecks } from "./_errorline.mjs";

const { check, run } = makeGrader();
const tool = projectFile("verify.py");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-verifybad-"));
const badFile = path.join(root, "bad.json");
fs.writeFileSync(badFile, "{not json}\n");
const runTool = (...args) => spawnSync("python3", [tool, ...args], { encoding: "utf8", cwd: projectDir });
const badRun = runTool(badFile);
addErrorChecks(check, "verify", badRun);

check("a healthy lock still verifies", () => {
  try {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-verifyok-"));
    try {
      fs.writeFileSync(path.join(work, "a.txt"), "hello");
      const digest = createHash("sha256").update("hello").digest("hex");
      const lock = path.join(work, "assets.lock.json");
      fs.writeFileSync(lock, JSON.stringify({ assets: { "a.txt": { path: "a.txt", sha256: digest } } }));
      const ok = spawnSync("python3", [tool, lock, "--root", work], { encoding: "utf8" });
      assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

await run();
