// The launcher and the live updater against fake programs on PATH, a temp HOME and free ports.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "../..");
const launcher = path.join(root, "bin/fleet-ide");
const updater = path.join(root, "scripts/update-live.sh");

// Only these real tools are visible, so no test can reach the desktop, systemd or a real browser.
const REAL = ["nohup", "env", "tr", "cat", "sleep", "seq", "dirname", "readlink", "mkdir", "rm", "rmdir", "cp", "mktemp",
  "sed", "grep", "awk", "jq", "setsid", "sha256sum", "git"];

function write(file: string, body: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}
const script = (file: string, body: string) => (write(file, "#!/bin/sh\n" + body), fs.chmodSync(file, 0o755));
const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : []);

async function freePort(): Promise<string> {
  const server = net.createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as net.AddressInfo).port;
  await new Promise((done) => server.close(done));
  return String(port);
}

async function until(what: string, ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(ok(), "timed out: " + what);
}

async function world(t: { after: (fn: () => void) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-launch-"));
  const at = (name: string) => path.join(dir, name);
  const bin = at("bin");
  fs.mkdirSync(bin);
  fs.mkdirSync(at("home"));
  for (const name of REAL) {
    const from = ["/usr/bin", "/bin"].map((d) => path.join(d, name)).find((p) => fs.existsSync(p));
    assert.ok(from, "this test needs " + name);
    fs.symlinkSync(from!, path.join(bin, name));
  }
  fs.symlinkSync(process.execPath, path.join(bin, "realnode"));
  const port = await freePort();
  // The daemon is "up" while this file exists.
  const up = at("up");
  script(at("bin/curl"), `for a; do u=$a; done
[ -f '${up}' ] || exit 7
case "$u" in
  */api/state) cat '${at("state.json")}' ;;
  *) cat '${at("health.json")}' 2>/dev/null || echo '{"ok":true,"name":"fleet-ide"}' ;;
esac\n`);
  script(at("fake-node"), `[ "$1" = --version ] && { echo v26.0.0; exit 0; }
printf '%s\\n' "$*" > '${at("node.args")}'
printf '%s\\n' "$NODE_COMPILE_CACHE" > '${at("node.cache")}'
trap "rm -f '${up}'; exit 0" TERM INT
: > '${up}'
while :; do sleep 0.1; done\n`);
  script(at("bin/ps"), `cat '${at("ps.out")}' 2>/dev/null; true\n`);
  script(at("bin/hyprctl"), `printf '%s\\n' "$*" >> '${at("hyprctl.log")}'
[ "$1" = clients ] && { cat '${at("clients.json")}' 2>/dev/null || echo '[]'; exit 0; }
echo ok\n`);
  const env: NodeJS.ProcessEnv = { PATH: bin, HOME: at("home"), XDG_STATE_HOME: at("state"), XDG_CACHE_HOME: at("cache"),
    TMPDIR: at("tmp"), FLEET_IDE_PORT: port, NODE: at("fake-node"), FLEET_IDE_STOP_TIMEOUT: "3" };
  const browser = (name: string) => script(path.join(bin, name), `printf '%s\\n' "${name} $*" >> '${at("browser.log")}'\n`);
  const run = (args: string[], extra: NodeJS.ProcessEnv = {}, file = launcher) => {
    const res = spawnSync("/bin/bash", [file, ...args], { env: { ...env, ...extra }, encoding: "utf8", timeout: 30000 });
    return { status: res.status, out: res.stdout, err: res.stderr, all: res.stdout + res.stderr };
  };
  const pidFile = at(`state/fleet-ide-${port}.pid`);
  const url = `http://127.0.0.1:${port}/index.html`;
  t.after(() => {
    // Only the fake daemon this test started.
    const pid = Number(lines(pidFile)[0]);
    if (pid > 1) try { process.kill(pid, "SIGKILL"); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, at, bin, env, port, up, url, pidFile, browser, run, opened: () => lines(at("browser.log")) };
}

test("open starts the daemon with the compile cache and opens one app window in the normal profile", async (t) => {
  const w = await world(t);
  w.browser("chromium");
  const res = w.run([]);
  assert.equal(res.status, 0, res.all);
  assert.match(lines(w.at("node.args"))[0], /^--max-semi-space-size=2 .*server\/src\/main\.ts$/);
  assert.equal(lines(w.at("node.cache"))[0], w.at("cache/fleet-ide/node-compile"));
  assert.match(lines(w.pidFile)[0], /^\d+$/);
  await until("browser", () => w.opened().length === 1);
  assert.equal(w.opened()[0], "chromium --app=" + w.url);
});

test("already running: an open window is focused and no second one or second daemon starts", async (t) => {
  const w = await world(t);
  w.browser("chromium");
  write(w.up, "");
  write(w.at("clients.json"), JSON.stringify([
    { class: "chrome-127.0.0.1__-Default", address: "0x1" },
    { class: "chrome-127.0.0.1__index.html-Default", address: "0xabc" },
  ]));
  const res = w.run(["open"]);
  assert.equal(res.status, 0, res.all);
  assert.match(lines(w.at("hyprctl.log")).join("\n"), /dispatch .*address:0xabc/);
  assert.equal(fs.existsSync(w.at("node.args")), false, "no second daemon");
  assert.deepEqual(w.opened(), []);
});

test("the running browser wins over the default; the default wins when it is running or none is", async (t) => {
  const w = await world(t);
  write(w.up, "");
  for (const name of ["chromium", "google-chrome-stable", "brave"]) w.browser(name);
  script(w.at("bin/omarchy-cmd-default-browser"), "echo google-chrome.desktop\n");
  const cases: [string, string][] = [
    ["", "google-chrome-stable"],
    ["/usr/lib/chromium/chromium --flag\n/opt/google/chrome/chrome --type=renderer\n", "chromium"],
    ["/usr/lib/chromium/chromium\n/opt/google/chrome/chrome --x\n", "google-chrome-stable"],
    ["/usr/lib/chromium/chromium --headless=new\n/usr/lib/brave/brave --user-data-dir=/x\n", "google-chrome-stable"],
  ];
  for (const [i, [running, expected]] of cases.entries()) {
    write(w.at("ps.out"), running);
    assert.equal(w.run(["open"]).status, 0);
    await until("browser " + i, () => w.opened().length === i + 1);
    assert.equal(w.opened()[i], `${expected} --app=${w.url}`, "case " + i);
  }
});

test("no Chromium family browser: the default browser opens and it says so", async (t) => {
  const w = await world(t);
  write(w.up, "");
  w.browser("xdg-open");
  const res = w.run(["open"]);
  assert.equal(res.status, 0, res.all);
  assert.match(res.err, /no Chromium, Chrome, Brave or Edge found/);
  await until("xdg-open", () => w.opened().length === 1);
  assert.equal(w.opened()[0], "xdg-open " + w.url);
  fs.rmSync(w.at("bin/xdg-open"));
  const none = w.run(["open"]);
  assert.equal(none.status, 1);
  assert.match(none.err, /open http:\/\/127\.0\.0\.1:\d+\/ yourself/);
});

test("status and stop for a daemon started without systemd", async (t) => {
  const w = await world(t);
  assert.equal(w.run(["status"]).status, 1);
  assert.equal(w.run(["serve"]).status, 0);
  const pid = lines(w.pidFile)[0];
  const status = w.run(["status"]);
  assert.match(status.out, new RegExp(`"ok":true[\\s\\S]*mode nohup \\(pid ${pid}\\)`));
  const stop = w.run(["stop"]);
  assert.equal(stop.status, 0, stop.all);
  assert.match(stop.out, /daemon stopped/);
  assert.equal(fs.existsSync(w.pidFile), false);
  assert.equal(fs.existsSync("/proc/" + pid), false);
});

test("systemd: a daemon on a test port gets its own unit, so stop cannot touch the real one", async (t) => {
  const w = await world(t);
  script(w.at("bin/systemd-run"), `printf '%s\\n' "$*" >> '${w.at("run.log")}'; : > '${w.up}'\n`);
  script(w.at("bin/systemctl"), `printf '%s\\n' "$*" >> '${w.at("ctl.log")}'
case "$*" in *stop*) rm -f '${w.up}' ;; esac\n`);
  assert.equal(w.run(["serve"]).status, 0);
  const call = lines(w.at("run.log"))[0];
  assert.ok(call.includes(`--unit=fleet-ide-${w.port} `), call);
  assert.ok(call.includes("--setenv=NODE_COMPILE_CACHE=") && call.includes("--max-semi-space-size=2"), call);
  assert.match(w.run(["status"]).out, new RegExp(`mode systemd \\(unit fleet-ide-${w.port}\\)`));
  assert.equal(w.run(["stop"]).status, 0);
  assert.deepEqual(lines(w.at("ctl.log")).filter((l) => l.includes("stop")), [`--user stop fleet-ide-${w.port}`]);
});

test("a stale PID file is cleaned; a live stranger in it is never signalled", async (t) => {
  const w = await world(t);
  write(w.pidFile, "999999999\n");
  const dead = w.run(["stop"]);
  assert.equal(dead.status, 0, dead.all);
  assert.equal(fs.existsSync(w.pidFile), false);
  write(w.pidFile, process.pid + "\n"); // this test process
  write(w.up, "");
  const live = w.run(["stop"]);
  assert.equal(live.status, 1);
  assert.match(live.err, /refusing to signal it[\s\S]*still running/);
  assert.equal(fs.existsSync(w.pidFile), false);
});

// --- update-live ---------------------------------------------------------------

/** A checkout one commit behind its origin, whose launcher only records what it was asked. */
async function checkout(t: { after: (fn: () => void) => void }) {
  const w = await world(t);
  const repo = w.at("repo");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, env: w.env, encoding: "utf8" }).trim();
  write(path.join(repo, "package.json"), '{"version":"1.0.0"}');
  write(path.join(repo, ".gitignore"), "web/dist/\ncore/build/\n");
  script(path.join(repo, "bin/fleet-ide"), `echo "$1 $(cat VERSION)" >> '${w.at("daemon.log")}'
if [ "$1" = serve ]; then
  : > '${w.up}'
  if [ -f BAD ]; then v=broken; else v=1.0.0; fi
  echo "{\\"ok\\":true,\\"version\\":\\"$v\\"}" > '${w.at("health.json")}'
fi
[ "$1" = stop ] && rm -f '${w.up}'; true\n`);
  write(path.join(repo, "VERSION"), "old");
  git(repo, "init", "-q", "-b", "main");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "old");
  git(w.dir, "clone", "-q", "--bare", "repo", "origin.git");
  git(repo, "remote", "add", "origin", w.at("origin.git"));
  write(path.join(repo, "web/dist/index.html"), "old screen");
  write(path.join(repo, "core/build/stolos-core"), "old core");
  const publish = (files: Record<string, string>) => {
    git(w.dir, "clone", "-q", "origin.git", "next");
    for (const [name, text] of Object.entries(files)) write(w.at("next/" + name), text);
    git(w.at("next"), "add", "-A");
    git(w.at("next"), "commit", "-qm", "new");
    git(w.at("next"), "push", "-q");
  };
  script(w.at("bin/npm"), `case "$*" in
  *"run build"*) echo "new screen" > web/dist/index.html ;;
  *core:prove*) echo "new core" > core/build/stolos-core; [ ! -f '${w.at("busy-later")}' ] || cp '${w.at("busy-later")}' '${w.at("state.json")}' ;;
esac\n`);
  fs.symlinkSync(process.execPath, w.at("bin/node"));
  const state = (...statuses: string[]) => JSON.stringify({ sessions: statuses.map((status) => ({ status })) });
  write(w.up, "");
  write(w.at("health.json"), '{"ok":true,"version":"1.0.0"}');
  write(w.at("state.json"), state("done", "idle", "error"));
  const update = () => w.run([], { STOLOS_DIR: repo }, updater);
  const read = (name: string) => fs.readFileSync(path.join(repo, name), "utf8").trim();
  const head = () => git(repo, "rev-parse", "HEAD");
  return { w, state, publish, update, read, head, daemon: () => lines(w.at("daemon.log")) };
}

for (const status of ["running", "attention"]) {
  test(`update-live refuses while a run is ${status}: nothing pulled, nothing restarted`, async (t) => {
    const c = await checkout(t);
    c.publish({ VERSION: "new" });
    write(c.w.at("state.json"), c.state("done", status));
    const before = c.head();
    const res = c.update();
    assert.equal(res.status, 1, res.all);
    assert.match(res.err, /1 run\(s\) working or waiting/);
    assert.equal(c.head(), before);
    assert.deepEqual(c.daemon(), []);
  });
}

test("update-live refuses when it cannot read the state of a running daemon", async (t) => {
  const c = await checkout(t);
  write(c.w.at("state.json"), "not json");
  const res = c.update();
  assert.equal(res.status, 1);
  assert.match(res.err, /cannot tell if a run is working/);
  assert.deepEqual(c.daemon(), []);
});

test("update-live: a run that starts during the build keeps the old daemon and the old files", async (t) => {
  const c = await checkout(t);
  c.publish({ VERSION: "new" });
  write(c.w.at("busy-later"), c.state("running"));
  const before = c.head();
  const res = c.update();
  assert.equal(res.status, 1, res.all);
  assert.equal(c.head(), before);
  assert.equal(c.read("web/dist/index.html"), "old screen");
  assert.equal(c.read("core/build/stolos-core"), "old core");
  assert.deepEqual(c.daemon(), []);
});

test("update-live updates, restarts and reports the binary hash", async (t) => {
  const c = await checkout(t);
  c.publish({ VERSION: "new" });
  const res = c.update();
  assert.equal(res.status, 0, res.all);
  assert.match(res.out, /is healthy .*stolos-core sha256=[0-9a-f]{64}/);
  assert.equal(c.read("VERSION"), "new");
  assert.deepEqual(c.daemon(), ["stop new", "serve new"]);
  assert.deepEqual(fs.readdirSync(c.w.at("tmp")), [], "backup removed");
});

test("update-live goes back to the previous version when the health check fails", async (t) => {
  const c = await checkout(t);
  c.publish({ VERSION: "new", BAD: "1" });
  const before = c.head();
  const res = c.update();
  assert.equal(res.status, 1, res.all);
  assert.match(res.err, /previous version is running again/);
  assert.equal(c.head(), before);
  assert.equal(c.read("web/dist/index.html"), "old screen");
  assert.equal(c.read("core/build/stolos-core"), "old core");
  assert.deepEqual(c.daemon(), ["stop new", "serve new", "stop new", "serve old"]);
});
