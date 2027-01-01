// The launcher against fake programs on PATH.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { write, script, lines, until, world } from "./launcher-kit.ts";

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

test("run ID: an open window is told which run to show and focused, a new one gets it in its address", async (t) => {
  const w = await world(t);
  w.browser("chromium");
  write(w.up, "");
  script(w.at("bin/curl"), `printf '%s\\n' "$*" >> '${w.at("curl.log")}'\n`);
  assert.equal(w.run(["run", "ses_abc"]).status, 0);
  await until("browser", () => w.opened().length === 1);
  assert.equal(w.opened()[0], "chromium --app=" + w.url + "?run=ses_abc");
  assert.match(lines(w.at("curl.log")).join("\n"), /-X POST .*\/api\/sessions\/ses_abc\/show/);
  write(w.at("clients.json"), JSON.stringify([{ class: "chrome-127.0.0.1__index.html-Default", address: "0xabc" }]));
  assert.equal(w.run(["run", "ses_abc"]).status, 0);
  assert.match(lines(w.at("hyprctl.log")).join("\n"), /dispatch .*address:0xabc/);
  assert.equal(w.opened().length, 1, "no second window");
  for (const bad of [[], ["../x"], ["a b"], ["$(x)"]]) assert.equal(w.run(["run", ...bad]).status, 2, String(bad));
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
  assert.ok(call.includes("--property=Restart=on-failure"), call);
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
