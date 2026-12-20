import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const repo = path.resolve(import.meta.dirname, "../..");

test("real fx smoke skips cleanly when fx is absent without creating scratch or spawning a run", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-fx-smoke-test-"));
  try {
    const missingFx = path.join(dir, "no-such-fx");
    const scratch = path.join(dir, "scratch-not-created");
    const result = spawnSync(process.execPath, [path.join(repo, "scripts", "smoke-real-fx.mjs")], {
      cwd: repo,
      env: {
        ...process.env,
        FLEET_IDE_FX: missingFx,
        FLEET_IDE_SMOKE_SCRATCH: scratch,
      },
      encoding: "utf8",
      timeout: 15_000,
    });
    assert.equal(result.status, 0, "absent fx exits cleanly with status 0: " + (result.stderr || ""));
    assert.match(result.stdout, /^SKIP: real fx smoke skipped: fx binary not found or not executable/m);
    assert.doesNotMatch(result.stdout, /PASSED|Turn ended|Real fx smoke:/);
    assert.equal(fs.existsSync(scratch), false, "no scratch workspace or daemon was created for the skipped run");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("real fx smoke isolates its empty vault and avoids web/dist", () => {
  const source = fs.readFileSync(path.join(repo, "scripts", "smoke-real-fx.mjs"), "utf8");
  assert.doesNotMatch(source, /FLEET_IDE_VAULT:\s*""/, "smoke does not leave vault empty, which would fall back to the default vault");
  assert.match(source, /const vault = path\.join\(tempRoot, "vault"\);/);
  assert.match(source, /FLEET_IDE_VAULT: vault/);
  assert.match(source, /FLEET_IDE_WEB: noWeb/);
  assert.match(source, /const noWeb = path\.join\(tempRoot, "no-web-build"\);/);
});
