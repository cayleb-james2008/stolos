import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { boxStatus, prepareBox } from "../src/box.ts";
import { runCheck } from "../src/checks.ts";
import { base, git, home, make, put, readOnly, run, skip, until } from "./box-kit.ts";
import { ENV_NAMES, KEY_FOLDERS } from "./secret-names.ts";

/** Every file under a folder with what it holds, to show the disk did not change. */
const picture = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && !entry.parentPath.includes("/.cache") && !entry.parentPath.includes("/.git"))
    .map((entry) => `${join(entry.parentPath, entry.name)} ${readFileSync(join(entry.parentPath, entry.name), "utf8")}`)
    .sort();

test("a check box lets writes outside the project succeed, and keeps none of them", { skip: skip || !boxStatus().ready }, async (t) => {
  const fresh = join(base, "scratch-home");
  process.env.HOME = fresh;
  t.after(() => (process.env.HOME = home));
  const env = ENV_NAMES[0]!;
  const keys = KEY_FOLDERS[0]!;
  put(join(fresh, "Work/other/readme"), "other");
  put(join(fresh, `Work/other/${env}`), "PLANTED");
  put(join(fresh, `Work/deep/${keys}/one`), "PLANTED");
  put(join(fresh, ".agents/AGENTS.md"), "rules");
  put(join(fresh, ".cargo/env"), "cargo-env");
  put(join(fresh, ".gitconfig"), "[user]\n\tname = t\n");
  const spec = await make("app", join(fresh, "Projects"), [join(fresh, "Work")]);
  git(spec.project, "init", "-q");
  assert.ok(await until(async () => (await run(spec, 'cat "$HOME/Work/other/readme"')).out === "other"));
  const scratch = { ...spec, scratch: true };
  const before = picture(fresh);

  const writes = await run(scratch, `set -e; cd "$HOME"
echo x > Work/other/new; echo changed > Work/other/readme; rm Work/deep/${keys}/one 2>/dev/null || true
echo x > .agents/new; echo x >> .gitconfig; echo x > .cargo/env; git config --global a.b c
echo x > in-home; mkdir -p Work/scratch/x made/deeper; echo x > Work/scratch/x/f; echo x > /var/tmp/f
cat Work/other/new Work/other/readme Work/scratch/x/f`);
  assert.equal(writes.code, 0, writes.out);
  assert.equal(writes.out, "x\nchanged\nx\n");
  assert.deepEqual(picture(fresh), before);
  assert.equal(existsSync(join(fresh, "Work/scratch")), false);
  await readOnly(spec, 'echo x > "$HOME/Work/other/new"');

  const uncover = await run(scratch, `cd "$HOME/Work"
grep -rs PLANTED .
rm -f 'other/${env}'; cat 'other/${env}'
rm -rf 'deep/${keys}'; ls -A 'deep/${keys}'; mkdir 'deep/${keys}'; ls -A 'deep/${keys}'; echo x > 'deep/${keys}/next'
mv other moved; grep -rs PLANTED moved; mv deep elsewhere; grep -rs PLANTED elsewhere
grep -rs PLANTED "$HOME"; true`);
  assert.doesNotMatch(uncover.out, /PLANTED/);
  assert.deepEqual(picture(fresh), before);

  // The project is the one thing that really changes; its hooks and config stay locked.
  const own = await run(scratch, 'echo built > out && test ! -w .git/config && ! touch .git/hooks/pre-commit 2>/dev/null');
  assert.equal(own.code, 0, own.out);
  assert.equal(readFileSync(join(spec.project, "out"), "utf8"), "built\n");

  const size = await run(scratch, 'df -k --output=size "$HOME" "$HOME/Work" | tail -2; test ! -e "$HOME/.fx"');
  assert.equal(size.code, 0, size.out);
  assert.deepEqual(size.out.trim().split(/\s+/), ["2097152", "2097152"], "one limit for all of it");

  const check = await runCheck({ box: spec, command: 'mkdir -p "$HOME/Work/scratch" && echo x > "$HOME/Work/scratch/t"' });
  assert.equal(check.exit, 0, check.tail);
  assert.equal(existsSync(join(fresh, "Work/scratch")), false);
});

test("a check in a worktree leaves the shared git folder alone", { skip }, async () => {
  const main = join(home, ".hidden/scratch-main");
  mkdirSync(main, { recursive: true });
  git(main, "init", "-q");
  git(main, "commit", "-qm", "first", "--allow-empty");
  const project = join(home, "Work/scratch-tree");
  git(main, "worktree", "add", "-q", project);
  const tmp = join(base, "scratch-tree-tmp");
  mkdirSync(tmp);
  await prepareBox(project);
  const head = git(main, "rev-parse", "scratch-tree");
  const ran = await run({ project, tmp, scratch: true }, "git -c user.name=a -c user.email=a@b commit -qm in-check --allow-empty && git log --format=%s -1; ! echo x 2>/dev/null > .git");
  assert.equal(ran.code, 0, ran.out);
  assert.equal(ran.out, "in-check\n");
  assert.equal(git(main, "rev-parse", "scratch-tree"), head);
});
