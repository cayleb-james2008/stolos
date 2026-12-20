import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "../..");
const binPath = path.join(root, "bin/fleet-ide");
const script = fs.readFileSync(binPath, "utf8");
const BASH = fs.existsSync("/bin/bash") ? "/bin/bash" : "/usr/bin/bash";

type RunResult = { status: number; stdout: string; stderr: string };

function runLauncher(args: string[], env: NodeJS.ProcessEnv, timeout = 20000): RunResult {
  const res = spawnSync(BASH, [binPath, ...args], {
    timeout,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return {
    status: res.status ?? -1,
    stdout: String(res.stdout || ""),
    stderr: String(res.stderr || ""),
  };
}

const PATH_COMMANDS = ["nohup", "tr", "cat", "sleep", "seq", "dirname", "readlink", "mkdir", "rm"];

function restrictedPath(stubBin: string): string {
  for (const cmd of PATH_COMMANDS) {
    const from = ["/usr/bin", "/bin"].map((d) => path.join(d, cmd)).find((p) => fs.existsSync(p));
    if (from) {
      const to = path.join(stubBin, cmd);
      if (!fs.existsSync(to)) fs.symlinkSync(from, to);
    }
  }
  return stubBin;
}

function writeExec(file: string, body: string): void {
  fs.writeFileSync(file, body, { mode: 0o755 });
  fs.chmodSync(file, 0o755);
}

type Fixture = {
  dir: string;
  stubBin: string;
  marker: string;
  active: string;
  state: string;
  home: string;
  systemctlLog: string;
  systemdRunLog: string;
  pidFile: string;
  curl: string;
  systemctl: string;
  systemdRun: string;
  fakeNode: string;
  systemdRunMode: "ok" | "fail";
};

function fixture(port: string, opts: { systemctlStopClears?: boolean; systemdRunMode?: "ok" | "fail" } = {}): Fixture {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-launcher-b14-"));
  const stubBin = path.join(dir, "bin");
  fs.mkdirSync(stubBin);
  const home = path.join(dir, "home");
  const state = path.join(dir, "state");
  fs.mkdirSync(home);
  fs.mkdirSync(state);
  restrictedPath(stubBin);
  const marker = path.join(dir, "daemon-up");
  const active = path.join(dir, "unit-active");
  const systemctlLog = path.join(dir, "systemctl.log");
  const systemdRunLog = path.join(dir, "systemd-run.log");
  const pidFile = path.join(state, "fleet-ide.pid");
  const curl = path.join(stubBin, "curl");
  writeExec(
    curl,
    "#!/bin/sh\n" +
      `if [ -f '${marker}' ]; then printf '{"ok":true,"name":"fleet-ide"}\\n'; exit 0; fi\n` +
      "exit 7\n",
  );
  const systemctl = path.join(stubBin, "systemctl");
  const stopBody = opts.systemctlStopClears === false ? "exit 0\n" : `rm -f '${active}' '${marker}'\nexit 0\n`;
  writeExec(
    systemctl,
    "#!/bin/sh\n" +
      `printf '%s\\n' "$*" >> '${systemctlLog}'\n` +
      'case "$*" in\n' +
      `  *is-active*) [ -f '${active}' ] && exit 0 || exit 3 ;;\n` +
      `  *stop*) ${stopBody} ;;\n` +
      "esac\n" +
      "exit 0\n",
  );
  const systemdRun = path.join(stubBin, "systemd-run");
  writeExec(
    systemdRun,
    "#!/bin/sh\n" +
      `printf '%s\\n' "$*" >> '${systemdRunLog}'\n` +
      `[ "${opts.systemdRunMode || "ok"}" = "fail" ] && exit 1\n` +
      `: > '${marker}'\n: > '${active}'\nexit 0\n`,
  );
  const fakeNode = path.join(dir, "fake-node");
  writeExec(
    fakeNode,
    "#!/bin/sh\n" +
      'if [ "${1:-}" = "--version" ]; then echo v26.0.0; exit 0; fi\n' +
      `trap "rm -f '${marker}'; exit 0" TERM INT\n` +
      `: > '${marker}'\n` +
      "while :; do sleep 0.2; done\n",
  );
  return {
    dir,
    stubBin,
    marker,
    active,
    state,
    home,
    systemctlLog,
    systemdRunLog,
    pidFile,
    curl,
    systemctl,
    systemdRun,
    fakeNode,
    systemdRunMode: opts.systemdRunMode || "ok",
  };
}

function envFor(f: Fixture, port: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PATH: f.stubBin,
    HOME: f.home,
    XDG_STATE_HOME: f.state,
    FLEET_IDE_PORT: port,
    NODE: f.fakeNode,
    FLEET_IDE_STOP_TIMEOUT: "3",
  };
}

function cleanup(f: Fixture): void {
  try {
    if (fs.existsSync(f.pidFile)) {
      const pid = Number(fs.readFileSync(f.pidFile, "utf8").trim());
      if (Number.isInteger(pid) && pid > 1) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // already gone
        }
      }
    }
  } finally {
    fs.rmSync(f.dir, { recursive: true, force: true });
  }
}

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
  execFileSync(BASH, ["-n", binPath], { timeout: 10000 });
});

test("open hands FLEET_IDE_URL for a custom port to the window process", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-launcher-"));
  try {
    const stubBin = path.join(dir, "bin");
    fs.mkdirSync(stubBin);
    restrictedPath(stubBin);
    // Health check always succeeds, so ensure_server never starts a daemon.
    writeExec(path.join(stubBin, "curl"), "#!/bin/sh\nexit 0\n");
    const fakePython = path.join(dir, "fake-python");
    writeExec(
      fakePython,
      "#!/bin/sh\necho \"WINDOW_URL=$FLEET_IDE_URL\"\necho \"WINDOW_ARG=$1\"\n",
    );
    const out = execFileSync(BASH, [binPath, "open"], {
      timeout: 15000,
      env: {
        ...process.env,
        PATH: stubBin,
        HOME: dir,
        XDG_STATE_HOME: path.join(dir, "state"),
        FLEET_IDE_PORT: "4799",
        PYTHON: fakePython,
      },
    }).toString();
    assert.match(out, /WINDOW_URL=http:\/\/127\.0\.0\.1:4799\//);
    assert.match(out, /fleet_ide_window\.py/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("stop reports failure instead of claiming success while the daemon still answers", () => {
  const f = fixture("4891", { systemctlStopClears: false });
  writeExec(f.curl, "#!/bin/sh\nexit 0\n");
  try {
    const res = runLauncher(["stop"], envFor(f, "4891"));
    assert.equal(res.status, 1);
    assert.match(res.stderr + res.stdout, /still running/);
    assert.equal(fs.existsSync(f.pidFile), false);
  } finally {
    cleanup(f);
  }
});

test("systemd start reports systemd mode and stop clears the unit", () => {
  const f = fixture("4892");
  try {
    const start = runLauncher(["serve"], envFor(f, "4892"));
    assert.equal(start.status, 0, start.stderr);
    assert.match(start.stdout, /http:\/\/127\.0\.0\.1:4892\//);
    assert.equal(fs.existsSync(f.pidFile), false, "systemd start writes no nohup pid file");
    assert.match(fs.readFileSync(f.systemdRunLog, "utf8"), /--user --unit=fleet-ide/);
    assert.match(fs.readFileSync(f.systemdRunLog, "utf8"), /server\/src\/main\.ts/);

    const status = runLauncher(["status"], envFor(f, "4892"));
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, /\{"ok":true/);
    assert.match(status.stdout, /fleet-ide: mode systemd \(unit fleet-ide\)/);

    const stop = runLauncher(["stop"], envFor(f, "4892"));
    assert.equal(stop.status, 0, stop.stderr);
    assert.match(stop.stdout, /fleet-ide daemon stopped/);
    assert.match(fs.readFileSync(f.systemctlLog, "utf8"), /--user stop fleet-ide/);
    assert.equal(fs.existsSync(f.marker), false, "unit marker cleared");
    assert.equal(runLauncher(["status"], envFor(f, "4892")).status, 1);
  } finally {
    cleanup(f);
  }
});

test("nohup start writes a pid file, reports nohup mode, and stop signals and cleans it", () => {
  const f = fixture("4893");
  fs.rmSync(f.systemdRun, { force: true });
  try {
    const start = runLauncher(["serve"], envFor(f, "4893"));
    assert.equal(start.status, 0, start.stderr);
    assert.match(start.stdout, /http:\/\/127\.0\.0\.1:4893\//);
    assert.doesNotMatch(start.stderr, /systemd-run failed/);
    const pid = Number(fs.readFileSync(f.pidFile, "utf8").trim());
    assert.ok(Number.isInteger(pid) && pid > 1, "pid file holds a pid");
    assert.match(fs.readFileSync(`/proc/${pid}/cmdline`, "utf8"), /server\/src\/main\.ts/);

    const status = runLauncher(["status"], envFor(f, "4893"));
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, /\{"ok":true/);
    assert.match(status.stdout, new RegExp("fleet-ide: mode nohup \\(pid " + pid + "\\)"));

    const stop = runLauncher(["stop"], envFor(f, "4893"));
    assert.equal(stop.status, 0, stop.stderr);
    assert.match(stop.stdout, /fleet-ide daemon stopped/);
    assert.equal(fs.existsSync(f.pidFile), false, "pid file cleaned");
    assert.equal(fs.existsSync(f.marker), false, "fake daemon removed its marker on TERM");
    assert.equal(fs.existsSync(`/proc/${pid}`), false, "fake daemon process is gone");
  } finally {
    cleanup(f);
  }
});

test("stale pid file with a dead pid is cleaned without failing stop", () => {
  const f = fixture("4894");
  try {
    fs.writeFileSync(f.pidFile, "999999\n");
    const res = runLauncher(["stop"], envFor(f, "4894"));
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /fleet-ide daemon stopped/);
    assert.equal(fs.existsSync(f.pidFile), false);
  } finally {
    cleanup(f);
  }
});

test("failed systemd-run falls back to nohup explicitly and stop still works", () => {
  const f = fixture("4895", { systemdRunMode: "fail" });
  try {
    const start = runLauncher(["serve"], envFor(f, "4895"));
    assert.equal(start.status, 0, start.stderr);
    assert.match(start.stdout, /http:\/\/127\.0\.0\.1:4895\//);
    assert.match(start.stderr, /systemd-run failed; falling back to nohup/);
    const pid = Number(fs.readFileSync(f.pidFile, "utf8").trim());
    assert.ok(Number.isInteger(pid) && pid > 1);
    assert.match(fs.readFileSync(f.systemdRunLog, "utf8"), /--unit=fleet-ide/);

    const status = runLauncher(["status"], envFor(f, "4895"));
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, new RegExp("fleet-ide: mode nohup \\(pid " + pid + "\\)"));

    const stop = runLauncher(["stop"], envFor(f, "4895"));
    assert.equal(stop.status, 0, stop.stderr);
    assert.match(stop.stdout, /fleet-ide daemon stopped/);
    assert.equal(fs.existsSync(f.pidFile), false);
    assert.equal(fs.existsSync(f.marker), false);
  } finally {
    cleanup(f);
  }
});

test("a stale pid file pointing at a live stranger is refused and the stranger is not signalled", () => {
  const f = fixture("4896", { systemctlStopClears: false });
  const stranger = spawn("/bin/sleep", ["30"], { stdio: "ignore" });
  try {
    fs.writeFileSync(f.pidFile, String(stranger.pid) + "\n");
    fs.writeFileSync(f.marker, "up");
    const res = runLauncher(["stop"], envFor(f, "4896"));
    assert.equal(res.status, 1, "still running, refused to signal stranger");
    assert.match(res.stderr, /refusing to signal it/);
    assert.match(res.stderr, /still running/);
    assert.doesNotThrow(() => process.kill(stranger.pid!, 0), "stranger process is still alive");
    assert.equal(fs.existsSync(f.pidFile), false, "stale pid file cleaned");
  } finally {
    try {
      stranger.kill("SIGKILL");
    } catch {
      // already gone
    }
    cleanup(f);
  }
});
