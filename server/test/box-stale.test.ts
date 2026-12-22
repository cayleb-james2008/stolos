import assert from "node:assert/strict";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { boxCommand, prepareBox, scanLimits, stillLooking } from "../src/box.ts";
import { base, git, home, make, put, run, skip, until } from "./box-kit.ts";
import { CONTAINER_NAMES, ENV_NAMES } from "./secret-names.ts";

test("a folder whose scan did not finish is never shown, and is named", { skip }, async (t) => {
  const fresh = join(base, "unfinished-home");
  process.env.HOME = fresh;
  const limit = scanLimits.ms;
  scanLimits.ms = 0;
  t.after(() => {
    process.env.HOME = home;
    scanLimits.ms = limit;
  });
  put(join(fresh, "Work/a/file"), "visible");
  const spec = await make("app", join(fresh, "Projects"), [join(fresh, "Work")]);
  assert.doesNotMatch((await run(spec, 'cat "$HOME/Work/a/file"')).out, /visible/);
  assert.ok(stillLooking().includes("Work"), stillLooking().join());

  // The next start of the app scans with its usual budget.
  scanLimits.ms = limit;
  const again = join(base, "finished-home");
  process.env.HOME = again;
  put(join(again, "Work/a/file"), "visible");
  const next = await make("app", join(again, "Projects"), [join(again, "Work")]);
  assert.ok(await until(async () => (await run(next, 'cat "$HOME/Work/a/file"')).out === "visible"));
  assert.deepEqual(stillLooking(), []);
});

test("a box is stale once the project has something to hide that it does not cover", { skip }, async () => {
  const spec = await make("stale");
  const at = (name: string) => join(spec.project, name);
  const first = ENV_NAMES[0]!;
  const second = join("conf", ENV_NAMES[1]!);
  const committed = CONTAINER_NAMES[0]!;
  git(spec.project, "init", "-q");
  put(at(committed), "committed");
  put(at(first), "PLANTED-1");
  git(spec.project, "add", committed);
  git(spec.project, "commit", "-qm", "first");
  await prepareBox(spec.project);
  const open = () => boxCommand(spec, ["true"]).isStale;
  let stale = open();
  assert.equal(stale(), false);

  // Neither an ordinary file nor writing into a covered one needs a new box.
  put(at("src/app.ts"), "code");
  writeFileSync(at(first), "PLANTED-1b");
  assert.equal(stale(), false);

  put(at(second), "PLANTED-2");
  assert.equal(stale(), true, "a new secret file");
  assert.equal((await run(spec, `cat '${first}' '${second}'; true`)).out.includes("PLANTED"), false, "the new box covers it");

  stale = open();
  assert.equal(stale(), false);
  put(at("next"), "PLANTED-3");
  renameSync(at("next"), at(first));
  assert.equal(stale(), true, "a replaced secret file");

  stale = open();
  writeFileSync(at(committed), "a real one now");
  assert.equal(stale(), true, "a committed file that changed");

  stale = open();
  git(spec.project, "remote", "add", "origin", "https://someone:PLANTED@example.invalid/r.git");
  assert.equal(stale(), true, "a login in a remote address");
  stale = open();
  assert.equal(stale(), false);

  // Removing a secret asks for nothing.
  rmSync(at(first));
  mkdirSync(at("empty"));
  assert.equal(stale(), false);
});
