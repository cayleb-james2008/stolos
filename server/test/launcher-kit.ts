// What the launcher and the live updater are tested in: fake programs on PATH, a temp HOME and free ports.
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const root = path.resolve(import.meta.dirname, "../..");
const launcher = path.join(root, "bin/fleet-ide");

// Only these real tools are visible, so no test can reach the desktop, systemd or a real browser.
const REAL = ["nohup", "env", "tr", "cat", "sleep", "seq", "dirname", "readlink", "mkdir", "rm", "rmdir", "cp", "mktemp",
  "sed", "grep", "awk", "jq", "setsid", "sha256sum", "git", "flock"];

export function write(file: string, body: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
}
export const script = (file: string, body: string) => (write(file, "#!/bin/sh\n" + body), fs.chmodSync(file, 0o755));
export const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean) : []);

export async function freePort(): Promise<string> {
  const server = net.createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as net.AddressInfo).port;
  await new Promise((done) => server.close(done));
  return String(port);
}

export async function until(what: string, ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(ok(), "timed out: " + what);
}

export async function world(t: { after: (fn: () => void) => void }) {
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
