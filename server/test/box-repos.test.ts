import assert from "node:assert/strict";
import { mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { prepareBox, type BoxSpec } from "../src/box.ts";
import { base, git, home, make, put, run, skip, until } from "./box-kit.ts";

// The address holds a fake login; "PLANTED" must never be readable from another repository.
const ADDRESS = "https://someone:PLANTED@example.invalid/r.git";

function repo(dir: string, ...init: string[]): string {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", ...init);
  put(join(dir, "file.txt"), "content");
  git(dir, "add", "file.txt");
  git(dir, "commit", "-qm", "first");
  git(dir, "remote", "add", "origin", ADDRESS);
  return dir;
}

const works = (dir: string) => `cd '${dir}' && git log --format=%s -1 && git show HEAD:file.txt && echo && git status --porcelain && echo "[$(git rev-parse --show-object-format)]"`;

test("other repositories hide their config's addresses and still work", { skip }, async (t) => {
  const fresh = join(base, "repos-home");
  process.env.HOME = fresh;
  t.after(() => (process.env.HOME = home));
  const work = join(fresh, "Work");
  const plain = repo(join(work, "plain"));
  const sha256 = repo(join(work, "sha256"), "--object-format=sha256");
  const perTree = repo(join(work, "per-tree"));
  git(perTree, "config", "extensions.worktreeConfig", "true");
  git(perTree, "config", "core.repositoryformatversion", "1");
  const outer = repo(join(work, "outer"));
  git(outer, "-c", "protocol.file.allow=always", "submodule", "add", "-q", plain, "libs/sub");
  git(join(outer, "libs/sub"), "remote", "set-url", "origin", ADDRESS);
  git(outer, "commit", "-qm", "first");
  const spec = await make("app", join(fresh, "Projects"), [work]);
  assert.ok(await until(async () => (await run(spec, `ls '${work}'`)).out.includes("plain")));
  const search = () => run(spec, `grep -rs PLANTED '${work}'; true`);
  assert.equal((await search()).out, "");
  for (const [dir, format] of [[plain, "sha1"], [sha256, "sha256"], [perTree, "sha1"], [outer, "sha1"], [join(outer, "libs/sub"), "sha1"]]) {
    const ran = await run(spec, works(dir!));
    assert.equal(ran.code, 0, `${dir}: ${ran.out}`);
    assert.equal(ran.out, `first\ncontent\n[${format}]\n`, dir);
  }
  // Cloned after the scan.
  repo(join(work, "later/inner"));
  assert.equal((await search()).out, "");
  assert.match(readFileSync(join(plain, ".git/config"), "utf8"), /PLANTED/);
});

test("the project's remotes stay, without their logins", { skip }, async () => {
  const spec = await make("remotes");
  repo(spec.project);
  git(spec.project, "remote", "add", "token", "https://PLANTED@example.invalid/t.git");
  git(spec.project, "remote", "add", "ssh", "ssh://git@example.invalid/s.git");
  git(spec.project, "config", "http.extraheader", "AUTHORIZATION: basic PLANTED");
  repo(join(spec.project, "vendor/nested"));
  await prepareBox(spec.project);
  const script = "git remote -v; git -C vendor/nested remote -v; cat .git/config vendor/nested/.git/config; git status --porcelain >/dev/null";
  for (const projectMode of ["write", "throwaway"] as const) {
    const ran = await run({ ...spec, projectMode }, script);
    assert.equal(ran.code, 0, ran.out);
    assert.doesNotMatch(ran.out, /PLANTED/, projectMode);
    assert.match(ran.out, /origin\s+https:\/\/example\.invalid\/r\.git/);
    assert.match(ran.out, /ssh:\/\/git@example\.invalid\/s\.git/);
  }
  assert.match(readFileSync(join(spec.project, ".git/config"), "utf8"), /PLANTED/);
});

test("a worktree's remotes lose their logins too", { skip }, async () => {
  const main = repo(join(home, ".hidden/logins"));
  git(main, "worktree", "add", "-q", join(home, "Work/logins-tree"));
  const spec = await make("logins-tree");
  const ran = await run(spec, `git remote -v; cat '${main}/.git/config'`);
  assert.equal(ran.code, 0, ran.out);
  assert.doesNotMatch(ran.out, /PLANTED/);
});

test("a secret-named link hides its target in another shown folder", { skip }, async (t) => {
  const fresh = join(base, "links-home");
  process.env.HOME = fresh;
  t.after(() => (process.env.HOME = home));
  put(join(fresh, "Documents/plain.txt"), "PLANTED");
  put(join(fresh, "Documents/dir/inside.txt"), "PLANTED");
  put(join(fresh, "Documents/open.txt"), "open");
  put(join(fresh, "Work/a/file"), "open");
  symlinkSync("../../Documents/plain.txt", join(fresh, "Work/a/tls.key"));
  symlinkSync("../../Documents/dir", join(fresh, "Work/a/secrets"));
  const spec: BoxSpec & { project: string } = await make("app", join(fresh, "Projects"), [join(fresh, "Work")]);
  const read = () => run(spec, 'cd "$HOME"; cat Documents/open.txt Work/a/file; grep -rs PLANTED Documents Work/a Work/a/tls.key; true');
  assert.ok(await until(async () => (await read()).out.includes("openopen")));
  assert.equal((await read()).out, "openopen");
  // Made after the scan.
  put(join(fresh, "Documents/later.txt"), "PLANTED");
  symlinkSync("../../Documents/later.txt", join(fresh, "Work/a/later.pem"));
  assert.equal((await read()).out, "openopen");
});
