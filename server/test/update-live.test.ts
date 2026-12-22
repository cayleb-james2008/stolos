// Bringing the live app up to date: it never interrupts a run, and what fails is put back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { root, write, script, lines, world } from "./launcher-kit.ts";

const updater = path.join(root, "scripts/update-live.sh");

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

test("update-live waits while another one is running", async (t) => {
  const c = await checkout(t);
  c.publish({ VERSION: "new" });
  const other = spawn("flock", [path.join(c.w.at("repo"), ".git"), "sh", "-c", `echo locked; sleep 1; echo "the other is done" >> '${c.w.at("daemon.log")}'`], { stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((done) => other.stdout.once("data", done));
  assert.equal(c.update().status, 0);
  assert.deepEqual(c.daemon(), ["the other is done", "stop new", "serve new"]);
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
