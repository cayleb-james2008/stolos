// Fake secret files, planted in a temp home, must never be readable inside the box. Names come from secret-names.ts.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, renameSync, symlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { prepareBox, which, type BoxSpec } from "../src/box.ts";
import { base, git, home, make, put, run, skip, until } from "./box-kit.ts";
import { isSecretFile, isSecretPath } from "../src/secret-files.ts";
import { CONTAINER_NAMES, ENV_NAMES, KEY_FOLDERS, KEY_NAMES, LOGIN_FOLDERS, NEAR_FOLDERS, NEAR_NAMES, OPEN_NAMES, WORDED_NAMES } from "./secret-names.ts";

const HIDDEN = [...ENV_NAMES, ...KEY_NAMES];
const quote = (path: string) => "'" + path + "'";
/** What the box gets to see of these files: name and content of each, or nothing when it cannot be opened. */
const look = async (spec: BoxSpec, files: string[]) => {
  const ran = await run(spec, files.map((f) => `printf '[%s]' ${quote(f)}; cat ${quote(f)} 2>/dev/null; echo`).join("; "));
  return new Map(ran.out.split("\n").flatMap((line) => { const m = /^\[(.+?)\](.*)$/.exec(line); return m ? [[m[1]!, m[2]!] as const] : []; }));
};
const nothingLeaks = (seen: Map<string, string>, files: string[], where: string) => {
  for (const file of files) assert.equal(seen.get(file), "", `${where}: ${file} is readable`);
};

test("secret files in the project are empty in every kind of box, and stay untouched on disk", { skip }, async () => {
  const spec = await make("planted");
  const secret = HIDDEN.flatMap((name) => [name, "deep/er/" + name]);
  const open = OPEN_NAMES.flatMap((name) => [name, "deep/" + name]);
  for (const file of [...secret, ...open]) put(join(spec.project, file), "PLANTED " + basename(file));
  for (const projectMode of ["write", "throwaway"] as const) {
    const seen = await look({ ...spec, projectMode }, [...secret, ...open]);
    nothingLeaks(seen, secret, projectMode);
    for (const file of open) assert.match(seen.get(file) ?? "", /PLANTED/, `${projectMode}: ${file} should be readable`);
  }
  const all = await run(spec, "grep -rl PLANTED . 2>/dev/null | sort");
  assert.deepEqual(all.out.trim().split("\n").map((f) => f.slice(2)).sort(), [...open].sort());
  for (const file of secret) assert.equal(readFileSync(join(spec.project, file), "utf8"), "PLANTED " + basename(file));
});

test("a secret file that appears later is hidden in the next box", { skip }, async () => {
  const spec = await make("later");
  put(join(spec.project, "src/a.txt"), "plain");
  assert.equal((await look(spec, ["src/a.txt"])).get("src/a.txt"), "plain");
  const late = HIDDEN.flatMap((name) => [name, "src/" + name, "src/new/" + name]);
  for (const file of late) put(join(spec.project, file), "PLANTED");
  nothingLeaks(await look(spec, late), late, "next box");
});

test("moving, linking or copying inside the box does not bring a secret back", { skip }, async () => {
  const spec = await make("tricks");
  const file = "conf/" + ENV_NAMES[0];
  put(join(spec.project, file), "PLANTED");
  const ran = await run(spec, [
    `mv ${quote(file)} conf/plain.txt`, `ln ${quote(file)} conf/hard.txt`, `cp ${quote(file)} conf/copy.txt`,
    `ln -s ${quote(basename(file))} conf/soft.txt`, "mv conf moved", "cat conf/* moved/* 2>/dev/null", "grep -r PLANTED . && echo LEAK", "true",
  ].join("; "));
  assert.doesNotMatch(ran.out, /PLANTED|LEAK/);
  assert.doesNotMatch((await run(spec, "grep -r PLANTED . ; true")).out, /PLANTED/, "the next box");
  assert.ok([join(spec.project, file), join(spec.project, "moved", basename(file))].some((f) => existsSync(f) && readFileSync(f, "utf8") === "PLANTED"), "the file itself is intact");
});

test("secret files in his other folders are never readable; the rest of those folders is", { skip }, async (t) => {
  const fresh = join(base, "fresh-home");
  process.env.HOME = fresh;
  t.after(() => (process.env.HOME = home));
  const other = join(fresh, "Work/other-project");
  const files = HIDDEN.flatMap((name) => [join(other, name), join(other, "a/b/c/d", name)]);
  for (const file of files) put(file, "PLANTED");
  put(join(other, "notes.txt"), "plain");
  const spec = await make("beside", join(fresh, "Projects"), [other, join(fresh, "Work/newer-project")]);
  // A folder is shown only once it was looked through, so nothing may leak before that either.
  const shown = await until(async () => {
    await prepareBox(spec.project, spec.reads);
    const seen = await look(spec, [...files, join(other, "notes.txt")]);
    for (const file of files) assert.equal(seen.get(file) ?? "", "", `${file} is readable`);
    return seen.get(join(other, "notes.txt")) === "plain";
  });
  assert.ok(shown, "the other folder never appeared");
  // Made after that look: near the top of a project, where they nearly always are, they are hidden at once.
  const late = [...HIDDEN.map((name) => join(fresh, "Work/newer-project", name)), ...HIDDEN.map((name) => join(other, "app", name))];
  for (const file of late) put(file, "PLANTED");
  const seen = await look(spec, late);
  for (const file of late) assert.equal(seen.get(file) ?? "", "", `${file} is readable`);
});
test("folders that hold logins do not exist in the box", { skip }, async () => {
  for (const folder of LOGIN_FOLDERS) put(join(home, folder, "token"), "PLANTED");
  const spec = await make("logins");
  const ran = await run(spec, LOGIN_FOLDERS.map((f) => `ls "$HOME/${f}/token" 2>/dev/null; cat "$HOME/${f}/token" 2>/dev/null`).join("; ") + "; echo end");
  assert.equal(ran.out.trim(), "end");
});

test("a committed test certificate can be read; env files, untracked and changed keys cannot", { skip }, async () => {
  const spec = await make("fixtures");
  const [fixture, edited, loose, forced] = ["test/ok/", "test/edited/", "test/loose/", "test/forced/"].map((dir) => dir + KEY_NAMES[0]) as [string, string, string, string];
  const env = "test/ok/" + ENV_NAMES[0];
  git(spec.project, "init", "-q");
  for (const file of [fixture, edited, env]) put(join(spec.project, file), "FAKE CERT");
  git(spec.project, "add", "-f", "-A");
  git(spec.project, "commit", "-qm", "fixtures");
  for (const file of [edited, loose, forced]) put(join(spec.project, file), "PLANTED");
  git(spec.project, "add", "-N", "-f", forced);
  const seen = await look(spec, [fixture, env, edited, loose, forced]);
  assert.equal(seen.get(fixture), "FAKE CERT");
  nothingLeaks(seen, [env, edited, loose, forced], "fixtures");
  // The box may write the index; saying "tracked" there must not open a file.
  const blob = git(spec.project, "hash-object", "-w", fixture).trim();
  await run(spec, `git update-index --add --cacheinfo 100644,${blob},${loose}; true`);
  nothingLeaks(await look(spec, [loose]), [loose], "after a forged index entry");
  assert.equal(dirname(fixture), "test/ok");
});

/** A separate fake home for one test, with these files in it. */
function otherHome(t: { after(fn: () => void): void }, name: string, files: string[]): string {
  const fresh = join(base, name);
  for (const file of files) put(join(fresh, file), "PLANTED " + file);
  process.env.HOME = fresh;
  t.after(() => (process.env.HOME = home));
  return fresh;
}
const topNames = async (spec: BoxSpec) => (await run(spec, 'ls "$HOME"')).out.split("\n").filter(Boolean).sort();

test("only the folders a box has a use for exist in it", { skip }, async (t) => {
  const fresh = otherHome(t, "shown-home", ["Desktop/a", "Documents/a", "Notes/vault/a", "Work/a", "Elsewhere/a", "Solo/a", "wallet-keys/a", ".hidden/p/a"]);
  const beside = await make("app", join(fresh, "Work"), [join(fresh, "Notes/vault"), join(fresh, "wallet-keys")]);
  assert.deepEqual(await topNames(beside), ["Desktop", "Documents", "Notes", "Work"]);
  const solo = await make("Solo", fresh);
  assert.deepEqual(await topNames(solo), ["Desktop", "Documents", "Solo"]);
  const hidden = await make("p", join(fresh, ".hidden"));
  assert.deepEqual(await topNames(hidden), ["Desktop", "Documents"]);
});

test("outside the project, what a name says is a key is hidden and near misses are not", { skip }, async (t) => {
  const files = [...KEY_FOLDERS.map((folder) => `Work/other/${folder}/inside.txt`), ...[...WORDED_NAMES, ...CONTAINER_NAMES].map((name) => "Work/other/" + name)];
  const near = [...NEAR_FOLDERS.map((folder) => `Work/other/${folder}/inside.txt`), ...NEAR_NAMES.map((name) => "Work/other/" + name)];
  const fresh = otherHome(t, "named-home", [...files, ...near, "Work/other/linked-target/inside.txt"]);
  symlinkSync("linked-target", join(fresh, "Work/other/passwords"));
  const spec = await make("beside", join(fresh, "Projects"), [join(fresh, "Work")]);
  const readable = async () => (await run(spec, 'grep -rhs PLANTED "$HOME/Work" "$HOME/Work/other/passwords/"')).out.split("\n").filter(Boolean).sort();
  assert.ok(await until(async () => (await readable()).length > 0));
  assert.deepEqual(await readable(), near.map((file) => "PLANTED " + file).sort());
  // Without setfattr an empty file stands in its place.
  const shown = which("setfattr") ? "directory\n" : "regular empty file\n";
  const listed = await run(spec, KEY_FOLDERS.map((folder) => `stat -c %F "$HOME/Work/other/${folder}"; ls -A "$HOME/Work/other/${folder}/" 2>/dev/null`).join("; "));
  assert.equal(listed.out, shown.repeat(KEY_FOLDERS.length), "a key folder shows as an empty folder");
  // A key folder made, or moved in, after the scan.
  put(join(fresh, "Work/late/app/secrets/deep/x.txt"), "PLANTED late");
  put(join(fresh, "Projects/elsewhere/keys/x.txt"), "PLANTED moved");
  renameSync(join(fresh, "Projects/elsewhere"), join(fresh, "Work/moved"));
  assert.deepEqual(await readable(), near.map((file) => "PLANTED " + file).sort());
  assert.equal(readFileSync(join(fresh, "Work/moved/keys/x.txt"), "utf8"), "PLANTED moved");
});

test("in the project, a key folder hides what git does not hold and is not source code", { skip }, async (t) => {
  const fresh = otherHome(t, "project-home", ["Work/my-keys/beside.txt"]);
  const spec = await make("app", join(fresh, "Work/my-keys"));
  git(spec.project, "init", "-q");
  const open = ["secrets/committed.json", "secrets/loader.ts", "keyboard/layout.json", ...NEAR_NAMES, "wallet.md"];
  const hidden = ["secrets/local.json", "config/credentials/deep/notes.md", "secrets/changed.json", "wallet.txt", ...CONTAINER_NAMES];
  for (const file of [...open, ...hidden]) put(join(spec.project, file), "PLANTED");
  git(spec.project, "add", "-f", "secrets/committed.json", "secrets/changed.json");
  put(join(spec.project, "secrets/changed.json"), "PLANTED since");
  const seen = await look(spec, [...open, ...hidden]);
  nothingLeaks(seen, hidden, "project");
  for (const file of open) assert.match(seen.get(file) ?? "", /PLANTED/, file);
  // The project sits in a key folder of its own: it still works, its neighbours stay hidden.
  assert.equal((await run(spec, "echo x > made")).code, 0);
  assert.doesNotMatch((await run(spec, "cat ../beside.txt; true")).out, /PLANTED \S/);
});

test("a project and its git folder inside a key folder work; the neighbours stay hidden", { skip }, async (t) => {
  const fresh = otherHome(t, "through-home", ["Work/secrets/beside.txt", "Work/secrets/deeper/other.txt"]);
  const main = join(fresh, "Work/secrets/repos/main");
  mkdirSync(main, { recursive: true });
  git(main, "init", "-q");
  git(main, "commit", "-qm", "one", "--allow-empty");
  mkdirSync(join(fresh, "Work/trees"));
  git(main, "worktree", "add", "-q", join(fresh, "Work/trees/wt"));
  const spec = await make("wt", join(fresh, "Work/trees"));
  const ran = await run(spec, 'git log --oneline && grep -rhs PLANTED "$HOME/Work/secrets"; true');
  assert.match(ran.out, /one/);
  assert.doesNotMatch(ran.out, /PLANTED/);
});

test("the path rule the snapshots share", () => {
  for (const path of ["secrets/a.json", "x/api-keys/a", ...CONTAINER_NAMES]) assert.equal(isSecretPath(path), true, path);
  for (const path of ["secrets/loader.ts", "secrets.json", "keyboard/a.json", ...NEAR_NAMES]) assert.equal(isSecretPath(path), false, path);
  for (const name of CONTAINER_NAMES) assert.equal(isSecretFile(name), true, name);
});
