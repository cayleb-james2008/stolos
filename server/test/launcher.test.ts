import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "../..");
const binPath = path.join(root, "bin/fleet-ide");
const script = fs.readFileSync(binPath, "utf8");

test("launcher passes the chosen port URL to the window", () => {
  assert.match(script, /FLEET_IDE_URL="\$URL"/);
  const urlAt = script.indexOf('FLEET_IDE_URL="$URL"');
  const execAt = script.search(/exec .*fleet_ide_window\.py/);
  assert.ok(urlAt >= 0 && execAt > urlAt, "window env must be set before exec");
});

test("launcher resolves python3 from PATH instead of a hard-coded path", () => {
  assert.doesNotMatch(script, /exec \/usr\/bin\/python3/);
  assert.match(script, /command -v python3/);
});

test("launcher script is syntactically valid bash", () => {
  execFileSync("bash", ["-n", binPath], { timeout: 10000 });
});

test("open hands FLEET_IDE_URL for a custom port to the window process", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-launcher-"));
  const stubBin = path.join(dir, "bin");
  fs.mkdirSync(stubBin);
  // Health check always succeeds, so ensure_server never starts a daemon.
  fs.writeFileSync(path.join(stubBin, "curl"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const fakePython = path.join(dir, "fake-python");
  fs.writeFileSync(
    fakePython,
    "#!/bin/sh\necho \"WINDOW_URL=$FLEET_IDE_URL\"\necho \"WINDOW_ARG=$1\"\n",
    { mode: 0o755 },
  );
  const out = execFileSync("bash", [binPath, "open"], {
    timeout: 15000,
    env: {
      ...process.env,
      PATH: stubBin + path.delimiter + (process.env.PATH || ""),
      FLEET_IDE_PORT: "4799",
      PYTHON: fakePython,
    },
  }).toString();
  assert.match(out, /WINDOW_URL=http:\/\/127\.0\.0\.1:4799\//);
  assert.match(out, /fleet_ide_window\.py/);
});

test("stop reports failure instead of claiming success while the daemon still answers", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-launcher-stop-"));
  const stubBin = path.join(dir, "bin");
  fs.mkdirSync(stubBin);
  fs.writeFileSync(path.join(stubBin, "curl"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  fs.writeFileSync(path.join(stubBin, "systemctl"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  let status = 0;
  let out = "";
  try {
    out = execFileSync("bash", [binPath, "stop"], {
      timeout: 15000,
      env: { ...process.env, PATH: stubBin + path.delimiter + (process.env.PATH || "") },
      stdio: ["ignore", "pipe", "pipe"],
    }).toString();
  } catch (err) {
    status = (err as { status?: number }).status ?? -1;
    out = String((err as { stderr?: Buffer }).stderr || "");
  }
  assert.equal(status, 1);
  assert.match(out, /still running/);
});
