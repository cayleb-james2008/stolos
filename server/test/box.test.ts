import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import { join } from "node:path";
import test, { mock } from "node:test";
import { boxCommand, boxStatus, prepareBox } from "../src/box.ts";
import { base, git, home, make, put, readOnly, run, skip } from "./box-kit.ts";

test("the project is writable and nothing outside it is", { skip }, async () => {
  const spec = await make("write");
  git(spec.project, "init", "-q");
  const ok = await run(spec, "echo hi > a.txt && cat && echo in > /tmp/t && exit 7", "from-stdin\n");
  assert.equal(ok.code, 7, ok.out);
  assert.equal(ok.out, "from-stdin\n");
  assert.equal(readFileSync(join(spec.project, "a.txt"), "utf8"), "hi\n");
  assert.equal(readFileSync(join(spec.tmp, "t"), "utf8"), "in\n");
  for (const script of [
    'echo x > "$HOME/new"',
    'echo x > "$HOME/Work/other/new"',
    "echo x > /usr/new",
    "echo x > /new",
    "echo x > .git/hooks/pre-commit",
    "echo x >> .git/config",
    "mv .git/hooks .git/old",
    "mv .git .git2",
  ]) await readOnly(spec, script);
  assert.equal((await run(spec, 'echo c > "$HOME/.cache/x" && echo c > "$HOME/.config/x"')).code, 0);
  assert.equal(existsSync(join(home, ".cache/x")), false);
  assert.equal(existsSync(join(home, ".config/x")), false);
});

test("only the listed hidden entries exist in the box's home", { skip }, async () => {
  const spec = await make("hidden");
  const ran = await run(spec, 'ls -A "$HOME"; ls -A "$HOME/.config"; cat "$HOME/Work/other/readme" "$HOME/.agents/AGENTS.md"');
  assert.deepEqual(
    ran.out.split("\n").filter((name) => name.startsWith(".")).sort(),
    [".agents", ".bun", ".cache", ".cargo", ".config", ".local", ".npm"],
  );
  assert.doesNotMatch(ran.out, /sometool|unlisted/);
  assert.match(ran.out, /other/);
  assert.match(ran.out, /rules/);
});

// The saved list is what a restart starts from. Ordinary names stand in for listed files here,
// so this covers how listed files are hidden, not which names get listed.
test("listed files in other folders show up empty; unscanned folders are not shown", { skip }, async (t) => {
  const fresh = join(base, "home2");
  const project = join(fresh, "here");
  put(join(fresh, "Work/a/deep/listed.txt"), "PLANTED");
  put(join(fresh, "Work/a/plain.txt"), "plain");
  symlinkSync("plain-target.txt", join(fresh, "Work/a/listed-link"));
  put(join(fresh, "Work/a/plain-target.txt"), "PLANTED");
  put(join(fresh, "Later/note"), "later");
  put(join(fresh, "Work/a/gone-soon.txt"), "PLANTED");
  const listed = ["deep/listed.txt", "listed-link", "gone-soon.txt"].map((name) => join(fresh, "Work/a", name));
  const odd = `Od d,:'"ü`;
  put(join(fresh, odd, "listed.txt"), "PLANTED");
  put(join(fresh, odd, "kept.txt"), "odd-kept");
  put(join(fresh, ".cache/stolos/box-scanned.json"), JSON.stringify({ [join(fresh, "Work")]: listed, [join(fresh, odd)]: [join(fresh, odd, "listed.txt")] }));
  mkdirSync(project, { recursive: true });
  process.env.HOME = fresh;
  t.after(() => (process.env.HOME = home));
  const tmp = join(base, "fresh-tmp");
  mkdirSync(tmp);
  rmSync(join(fresh, "Work/a/gone-soon.txt"));
  // No prepareBox: the command is built before the new scan can finish.
  const spec = { project, tmp, reads: [join(fresh, "Work"), join(fresh, odd), join(fresh, "Later")] };
  const ran = await run(spec, 'cd "$HOME"; cat Work/a/deep/listed.txt Work/a/listed-link Work/a/plain-target.txt; cat Work/a/plain.txt Od*/listed.txt Od*/kept.txt; ls Later');
  assert.doesNotMatch(ran.out, /PLANTED|^note/m);
  assert.match(ran.out, /plain/);
  assert.match(ran.out, /odd-kept/);
  assert.equal(readFileSync(join(fresh, "Work/a/deep/listed.txt"), "utf8"), "PLANTED");
  assert.equal(existsSync(join(fresh, "Work/a/gone-soon.txt")), false);
  await readOnly(spec, 'echo x > "$HOME/Work/a/plain.txt"');
});

test("a Python module installed for the user is usable in the box, and stays read-only", { skip }, async () => {
  const version = execFileSync("python3", ["-c", "import sys; print('%d.%d' % sys.version_info[:2])"], { encoding: "utf8" }).trim();
  const site = join(home, `.local/lib/python${version}/site-packages`);
  put(join(site, "stolostestmod.py"), "VALUE = 42\n");
  const spec = await make("pythonmod");
  const ran = await run(spec, "python3 -c 'import stolostestmod; print(stolostestmod.VALUE)'");
  assert.equal(ran.code, 0, ran.out);
  assert.equal(ran.out.trim(), "42");
  await readOnly(spec, `echo x > '${site}/stolostestmod.py'`);
});

test("the environment is clean, also in process 1", { skip }, async () => {
  const spec = await make("env");
  process.env.STOLOS_PLANTED = "INHERITED";
  try {
    const ran = await run({ ...spec, env: { GIVEN: "yes" } }, "env; tr '\\0' '\\n' < /proc/1/environ; id -u; uname -n");
    assert.doesNotMatch(ran.out, /INHERITED/);
    assert.match(ran.out, /^GIVEN=yes$/m);
    assert.match(ran.out, /^TERM=dumb$/m);
    assert.match(ran.out, new RegExp(`^${process.getuid!()}$`, "m"));
    assert.match(ran.out, /^stolos$/m);
  } finally {
    delete process.env.STOLOS_PLANTED;
  }
});

test("throwaway leaves the disk unchanged", { skip }, async () => {
  const spec = await make("throwaway");
  git(spec.project, "init", "-q");
  writeFileSync(join(spec.project, "keep"), "before");
  git(spec.project, "add", "-A");
  git(spec.project, "commit", "-qm", "one");
  const head = git(spec.project, "rev-parse", "HEAD");
  const ran = await run(
    { ...spec, projectMode: "throwaway" },
    "echo after > keep && echo x > made && git -c user.name=t -c user.email=t@t commit -qam two && cat keep",
  );
  assert.equal(ran.code, 0, ran.out);
  assert.equal(ran.out, "after\n");
  assert.equal(readFileSync(join(spec.project, "keep"), "utf8"), "before");
  assert.equal(existsSync(join(spec.project, "made")), false);
  assert.equal(git(spec.project, "rev-parse", "HEAD"), head);
});

test("the project wins in a hidden folder and under /tmp", { skip }, async (t) => {
  const hidden = await make("wt", join(home, ".hidden/trees"));
  assert.equal((await run(hidden, "echo y > y")).code, 0);
  assert.equal(readFileSync(join(hidden.project, "y"), "utf8"), "y\n");
  const temp = realpathSync(mkdtempSync("/tmp/stolos-box-test-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const under = await make("p", temp);
  assert.equal((await run(under, "echo z > z")).code, 0);
  assert.equal(readFileSync(join(under.project, "z"), "utf8"), "z\n");
  assert.throws(() => boxCommand({ ...hidden, project: home }, ["true"]), /home folder/);
});

const commit = "git -c user.name=t -c user.email=t@t commit -q";

test("a worktree can commit, and the real git folder stays guarded", { skip }, async () => {
  const main = join(home, ".hidden/main");
  mkdirSync(main, { recursive: true });
  git(main, "init", "-q");
  git(main, "commit", "-qm", "one", "--allow-empty");
  git(main, "worktree", "add", "-q", join(home, "Work/tree"));
  rmSync(join(main, ".git/hooks"), { recursive: true });
  const spec = await make("tree");
  const ran = await run(spec, `echo w > w && git add w && ${commit} -m two`);
  assert.equal(ran.code, 0, ran.out);
  assert.match(git(spec.project, "log", "--oneline"), /two/);
  for (const script of [
    `echo x > '${main}/.git/hooks/pre-commit'`,
    `echo x >> '${main}/.git/config'`,
    `echo /tmp > '${main}/.git/worktrees/tree/commondir'`,
    `mv '${main}/.git/worktrees/tree' '${main}/.git/worktrees/gone'`,
    "echo 'gitdir: /tmp' > .git",
  ]) await readOnly(spec, script);
});

test("a .git file cannot open some other folder", { skip }, async () => {
  const victim = join(home, ".hidden/victim");
  mkdirSync(victim, { recursive: true });
  git(victim, "init", "-q");
  const spec = await make("pointer");
  writeFileSync(join(spec.project, ".git"), `gitdir: ${victim}/.git\n`);
  const ran = await run(spec, `echo x > '${victim}/.git/added'`);
  assert.notEqual(ran.code, 0);
  assert.equal(existsSync(join(victim, ".git/added")), false);
});

test("missing hooks and config, and hooks kept in the project, are still locked", { skip }, async () => {
  const spec = await make("bare-git");
  git(spec.project, "init", "-q");
  git(spec.project, "config", "core.hooksPath", ".husky/_");
  rmSync(join(spec.project, ".git/hooks"), { recursive: true });
  await readOnly(spec, "echo x > .git/hooks/pre-commit");
  await readOnly(spec, "echo x > .husky/_/pre-commit");
  await readOnly(spec, "mv .husky gone");
  const ran = await run(spec, `git status --porcelain && ${commit} --allow-empty -m one --no-verify`);
  assert.equal(ran.code, 0, ran.out);
  assert.equal(git(spec.project, "status", "--porcelain"), "");
});

test("the engine box has its own folder, with chosen files mounted over it", { skip }, async () => {
  const spec = await make("engine");
  const settings = join(base, "generated.json");
  const agents = join(base, "agents");
  writeFileSync(settings, "generated-settings");
  put(join(agents, "helper.md"), "profile");
  assert.match((await run(spec, 'ls "$HOME/.fx" 2>&1')).out, /No such file/);
  const ran = await run({ ...spec, engine: true }, 'cat "$HOME/.fx/settings.json"; echo state > "$HOME/.fx/sessions/state"');
  assert.equal(ran.out, "host-settings");
  assert.equal(readFileSync(join(home, ".fx/sessions/state"), "utf8"), "state\n");
  await readOnly({ ...spec, engine: true }, 'echo x > "$HOME/.fx/settings.json"');
  const over = await run(
    {
      ...spec,
      engine: true,
      extraReadOnly: [
        { from: settings, to: join(home, ".fx/settings.json") },
        { from: agents, to: join(home, ".fx/agents") },
        { from: join(base, "gone"), to: join(home, ".fx/gone") },
      ],
    },
    'cat "$HOME/.fx/settings.json" "$HOME/.fx/agents/helper.md"',
  );
  assert.equal(over.out, "generated-settingsprofile");
  assert.equal(readFileSync(join(home, ".fx/settings.json"), "utf8"), "host-settings");
});

test("a missing program is reported in plain words", { skip }, () => {
  const path = process.env.PATH!;
  const find = (name: string) => execFileSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).trim();
  try {
    for (const [absent, reason] of [["pasta", /pasta\) is not installed/], ["bwrap", /bwrap\) is not installed/]] as const) {
      const bin = join(base, `without-${absent}`);
      mkdirSync(bin);
      for (const name of ["bwrap", "pasta", "setpriv", "true"]) {
        if (name !== absent) symlinkSync(find(name), join(bin, name));
      }
      process.env.PATH = bin;
      const result = boxStatus();
      assert.equal(result.ready, false);
      assert.match(result.missing.join(), reason);
      assert.throws(() => boxCommand({ project: join(base, "p"), tmp: base }, ["true"]), /box cannot start/);
      process.env.PATH = path;
    }
  } finally {
    process.env.PATH = path;
  }
});

test("an engine box on a fresh home can save its state", { skip }, async (t) => {
  const fresh = join(base, "engine-home");
  const project = join(fresh, "p");
  const tmp = join(base, "engine-home-tmp");
  mkdirSync(project, { recursive: true });
  mkdirSync(tmp);
  process.env.HOME = fresh;
  t.after(() => (process.env.HOME = home));
  await prepareBox(project);
  const ran = await run({ project, tmp, engine: true }, 'echo saved > "$HOME/.fx/sessions/state"');
  assert.equal(ran.code, 0, ran.out);
  assert.equal(readFileSync(join(fresh, ".fx/sessions/state"), "utf8"), "saved\n");
  assert.equal(statSync(join(fresh, ".fx")).mode & 0o777, 0o700);
});

test("a home with no tool folders, and no HOME at all, still give a box", { skip }, async (t) => {
  const bare = join(base, "bare-home");
  mkdirSync(bare);
  const tmp = join(base, "bare-tmp");
  mkdirSync(tmp);
  const project = join(bare, "p");
  mkdirSync(project);
  t.after(() => {
    mock.restoreAll();
    syncBuiltinESMExports();
    process.env.HOME = home;
  });
  process.env.HOME = bare;
  await prepareBox(project);
  assert.equal((await run({ project, tmp }, "echo ok > made")).code, 0);
  // Without HOME the system's answer is used; stand in for it so the real home is not touched.
  delete process.env.HOME;
  mock.method(os, "homedir", () => bare);
  syncBuiltinESMExports();
  const ran = await run({ project, tmp }, 'echo "$HOME"; cat made');
  assert.equal(ran.out, `${bare}\nok\n`);
});

test("a project path with spaces, quotes and non-ASCII letters", { skip }, async () => {
  const spec = await make(`it's "a" $pr; (ö) 项目, x:y`);
  git(spec.project, "init", "-q");
  const ran = await run(spec, "echo x > 'a b' && git add -A && git -c user.name=t -c user.email=t@t commit -qm one && pwd");
  assert.equal(ran.code, 0, ran.out);
  assert.equal(ran.out, `${spec.project}\n`);
  assert.match(git(spec.project, "log", "--oneline"), /one/);
  await readOnly(spec, "echo x > .git/hooks/pre-commit");
});
