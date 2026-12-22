import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { committedUnchanged } from "../src/box-git.ts";
import { guardGit } from "../src/box.ts";
import { git, home, make, run, skip, until } from "./box-kit.ts";

const repo = async (name: string) => {
  const spec = await make(name);
  git(spec.project, "init", "-q");
  git(spec.project, "commit", "-qm", "one", "--allow-empty");
  return { ...spec, commondir: join(spec.project, ".git/commondir"), extra: join(spec.project, ".git/config.worktree") };
};

test("the box writes no commondir of its own", { skip }, async () => {
  const spec = await repo("clean");
  assert.equal((await run(spec, "git status")).code, 0);
  assert.equal(existsSync(spec.commondir), false);
  assert.equal(existsSync(spec.extra), false);
});

test("a commondir or config.worktree made in the box is removed while it runs", { skip }, async (t) => {
  const spec = await repo("planted");
  const release = guardGit(spec.project);
  t.after(release);
  // Gone in a few ms; a busy computer may need seconds to get round to it.
  const gone = 'for i in $(seq 750); do [ -e "$f" ] || exit 0; sleep 0.02; done; exit 1';
  for (const name of ["commondir", "config.worktree"]) {
    const ran = await run(spec, `f=.git/${name}; echo /tmp > "$f"; ${gone}`);
    assert.equal(ran.code, 0, `${name} stayed ${ran.out}`);
  }
  // A folder of that name would break git, so it goes too.
  assert.equal((await run(spec, `f=.git/commondir; mkdir -p "$f/x"; ${gone}`)).code, 0);
});

test("a planted folder that cannot go at once is removed as soon as it can", { skip }, async (t) => {
  const spec = await repo("stuck");
  t.after(guardGit(spec.project));
  const inner = join(spec.commondir, "inner");
  mkdirSync(join(inner, "deep"), { recursive: true });
  chmodSync(inner, 0o000);
  await new Promise((done) => setTimeout(done, 150));
  assert.equal(existsSync(spec.commondir), true);
  // What changes inside it is no event for the folder that is watched.
  chmodSync(inner, 0o700);
  for (let i = 0; i < 200 && existsSync(spec.commondir); i++) await new Promise((done) => setTimeout(done, 20));
  assert.equal(existsSync(spec.commondir), false);
});

test("the last look removes what the watch had no time for, with two boxes at once", { skip }, async () => {
  const spec = await repo("two");
  const first = guardGit(spec.project);
  writeFileSync(spec.commondir, "/tmp\n");
  // Planted before the second box started: still not an old file to it.
  const second = guardGit(spec.project);
  first();
  first();
  assert.equal(existsSync(spec.commondir), false);
  writeFileSync(spec.commondir, "/tmp\n");
  second();
  assert.equal(existsSync(spec.commondir), false);
  // Released: nothing is watched any more.
  writeFileSync(spec.commondir, "/tmp\n");
  await new Promise((done) => setTimeout(done, 100));
  assert.equal(existsSync(spec.commondir), true);
});

test("what was there before, or is wanted, is left alone", { skip }, async () => {
  const spec = await repo("before");
  writeFileSync(spec.commondir, ".\n");
  const release = guardGit(spec.project);
  git(spec.project, "config", "extensions.worktreeConfig", "true");
  writeFileSync(spec.extra, "[core]\n");
  release();
  assert.equal(readFileSync(spec.commondir, "utf8"), ".\n");
  assert.equal(existsSync(spec.extra), true);
});

test("a linked worktree keeps its commondir; the main folder is guarded", { skip }, async (t) => {
  const main = join(home, ".hidden/guarded");
  mkdirSync(main, { recursive: true });
  git(main, "init", "-q");
  git(main, "commit", "-qm", "one", "--allow-empty");
  git(main, "worktree", "add", "-q", join(home, "Work/linked"));
  const project = join(home, "Work/linked");
  const release = guardGit(project);
  t.after(release);
  git(main, "worktree", "add", "-q", join(home, "Work/later"));
  writeFileSync(join(main, ".git/commondir"), "/tmp\n");
  assert.ok(await until(() => !existsSync(join(main, ".git/commondir"))));
  release();
  for (const name of ["linked", "later"]) assert.ok(existsSync(join(main, ".git/worktrees", name, "commondir")));
});

test("the guard does not keep the app alive, and looks once more when it exits", { skip }, async () => {
  const spec = await repo("exit");
  const code = `import { guardGit } from ${JSON.stringify(new URL("../src/box.ts", import.meta.url).href)};
    import { writeFileSync } from "node:fs";
    guardGit(process.argv[1]); writeFileSync(process.argv[1] + "/.git/commondir", "/tmp");`;
  execFileSync(process.execPath, ["--input-type=module", "-e", code, spec.project], { timeout: 10_000 });
  assert.equal(existsSync(spec.commondir), false);
  assert.doesNotThrow(() => guardGit(join(home, "Work"))());
});

// Ordinary names: this is the rule for which listed files stay readable, not which names get listed.
test("only a tracked file that still matches the index is exempt from hiding", { skip }, async () => {
  const spec = await repo("exempt");
  const [same, changed, loose, forced] = ["same", "changed", "loose", "forced"].map((name) => join(spec.project, `${name}.txt`));
  const all = [same!, changed!, loose!, forced!];
  for (const file of all) writeFileSync(file, `${file} first`);
  git(spec.project, "add", "same.txt", "changed.txt");
  writeFileSync(changed!, "something else now");
  assert.deepEqual([...committedUnchanged(spec.project, all)], [same]);
  // What the box can do without reading a file: name it in the index.
  git(spec.project, "add", "--intent-to-add", "loose.txt");
  const other = git(spec.project, "rev-parse", ":same.txt").trim();
  git(spec.project, "update-index", "--add", "--cacheinfo", `100644,${other},forced.txt`);
  git(spec.project, "update-index", "--assume-unchanged", "forced.txt");
  assert.deepEqual([...committedUnchanged(spec.project, all)], [same]);
  writeFileSync(same!, "edited later, index untouched");
  assert.deepEqual([...committedUnchanged(spec.project, all)], []);
});
