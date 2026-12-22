// Folders with something mounted inside them. The file runs itself again in a user namespace that may mount,
// keeping his user id: real tmpfs folders are mounted inside fake homes, then the right to mount is given up
// (bwrap refuses to run while holding it) and the tests run there.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { boxCommand, prepareBox } from "../src/box.ts";
import { runCheck } from "../src/checks.ts";
import { base, git, home, make, put, run, skip, until } from "./box-kit.ts";
import { CONTAINER_NAMES, ENV_NAMES, KEY_FOLDERS } from "./secret-names.ts";

const UNSHARE = ["--user", "--map-current-user", "--mount", "--keep-caps"];
const inside = process.env.STOLOS_MOUNT_TEST === "1";

// Everything that is a mount point, in the fake homes.
const MOUNTS = [
  "drive-home/Documents/nas", "drive-home/Documents/team/share drive", "volume-home/Work/app/data", "tiny-home/Desktop/Tiny",
  "many-home/Documents/nas", "fx-mount-home/.fx/kept-elsewhere", "fx-mount-home/.cargo/registry/index",
];

if (!inside) {
  const able = !skip && spawnSync("unshare", [...UNSHARE, "mount", "-t", "tmpfs", "none", "/mnt"]).status === 0;
  test("folders with a mount inside", { skip: able ? false : "cannot mount in a user namespace here" }, (t) => {
    const root = realpathSync(mkdtempSync(join(process.env.TMPDIR || tmpdir(), "mounts-")));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const points = MOUNTS.map((point) => join(root, point));
    for (const point of points) mkdirSync(point, { recursive: true });
    const env: NodeJS.ProcessEnv = { ...process.env, STOLOS_MOUNT_TEST: "1", STOLOS_MOUNT_ROOT: root };
    delete env.NODE_TEST_CONTEXT;
    const script = 'while [ "$1" != -- ]; do mount -t tmpfs none "$1" || exit 9; shift; done; shift; exec setpriv --inh-caps=-all --ambient-caps=-all "$@"';
    const node = [process.execPath, "--test", "--test-reporter=tap", fileURLToPath(import.meta.url)];
    const ran = spawnSync("unshare", [...UNSHARE, "sh", "-c", script, "sh", ...points, "--", ...node], { env, encoding: "utf8", timeout: 120_000 });
    assert.equal(ran.status, 0, ran.stdout.slice(-4000) + ran.stderr.slice(-2000));
    assert.match(ran.stdout, /# pass 5\b/);
  });
} else {
  const env = ENV_NAMES[0]!;
  const keys = KEY_FOLDERS[0]!;
  const container = CONTAINER_NAMES[0]!;
  const at = (name: string) => {
    const fresh = join(process.env.STOLOS_MOUNT_ROOT!, name);
    process.env.HOME = fresh;
    return fresh;
  };
  const shown = (spec: Parameters<typeof run>[0], file: string) => until(async () => (await run(spec, `cat "$HOME/${file}"`)).code === 0);

  test("a shown folder with a drive in it is shown, its secrets and the drive's are not", async () => {
    const fresh = at("drive-home");
    const docs = join(fresh, "Documents");
    put(join(docs, "plain.txt"), "plain;");
    put(join(docs, env), "PLANTED");
    put(join(docs, keys, "one"), "PLANTED");
    put(join(docs, "work/readme"), "work;");
    put(join(docs, "work", container), "PLANTED");
    put(join(docs, "nas/notes.txt"), "nas;");
    put(join(docs, "nas", env), "PLANTED");
    put(join(docs, "nas/deep/er", container), "PLANTED");
    put(join(docs, "nas", keys, "one"), "PLANTED");
    put(join(docs, "team/share drive/file"), "team;");
    put(join(docs, "team", env), "PLANTED");
    put(join(docs, "team/share drive", env), "PLANTED");
    symlinkSync(join("nas", env), join(docs, "tls.key"));
    mkdirSync(join(docs, "repo"));
    git(join(docs, "repo"), "init", "-q");
    git(join(docs, "repo"), "remote", "add", "origin", "https://someone:PLANTED@example.invalid/r.git");
    const spec = await make("app", join(fresh, "Projects"), [docs]);
    assert.ok(await shown(spec, "Documents/plain.txt"));
    const read = 'cd "$HOME/Documents"; cat plain.txt work/readme nas/notes.txt "team/share drive/file"; echo; grep -rs PLANTED . tls.key; git -C repo rev-parse --git-dir';
    assert.equal((await run(spec, read)).out, "plain;work;nas;team;\n.git\n");
    const write = await run(spec, 'cd "$HOME/Documents"; for f in new nas/new work/new "team/share drive/new" "$(ls -d *)/x"; do (echo x > "$f") 2>/dev/null && echo "WROTE $f"; done; (echo x > ' + keys + '/new) 2>/dev/null && echo WROTE; true');
    assert.equal(write.out, "");

    // A check still runs: what can be made writable is, and nothing stays.
    const check = await runCheck({ box: spec, command: 'cd "$HOME" && echo x > Documents/work/new && echo x > Documents/nas/new && echo x > in-home && ! grep -rs PLANTED Documents && echo built > "$OLDPWD/built"' });
    assert.equal(check.exit, 0, check.tail);
    assert.doesNotMatch(check.tail, /PLANTED|bwrap/);
    assert.equal(existsSync(join(docs, "work/new")) || existsSync(join(docs, "nas/new")), false);
    assert.equal(readFileSync(join(spec.project, "built"), "utf8"), "built\n");
  });

  test("a project with a volume in it works, and says why the old files cannot be checked", async () => {
    const fresh = at("volume-home");
    const spec = await make("app", join(fresh, "Work"));
    put(join(spec.project, "data/rows"), "rows;");
    put(join(spec.project, "data", env), "PLANTED");
    put(join(spec.project, env), "PLANTED");
    await prepareBox(spec.project);
    const ran = await run(spec, "cat data/rows; echo more >> data/rows; echo x > out; grep -rs PLANTED .; true");
    assert.equal(ran.out, "rows;");
    assert.equal(readFileSync(join(spec.project, "data/rows"), "utf8"), "rows;more\n");
    const now = await runCheck({ box: spec, command: "test -f data/rows" });
    assert.equal(now.exit, 0, now.tail);
    const before = await runCheck({ box: { ...spec, projectMode: "throwaway" }, command: "true" });
    assert.equal(before.exit, null);
    assert.match(before.tail, /could not be checked: .*\/data is mounted inside the project/);
    assert.doesNotMatch(before.tail, /bwrap/);
  });

  test("a project that is itself the mount is like any other", async () => {
    const fresh = at("tiny-home");
    const project = join(fresh, "Desktop/Tiny");
    put(join(project, "file"), "old;");
    put(join(project, env), "PLANTED");
    put(join(fresh, "Desktop/beside"), "beside;");
    put(join(fresh, "Desktop", env), "PLANTED");
    const tmp = join(base, "tiny-tmp");
    mkdirSync(tmp);
    await prepareBox(project);
    const spec = { project, tmp };
    assert.ok(await shown(spec, "Desktop/beside"));
    assert.equal((await run(spec, 'cat file "$HOME/Desktop/beside"; grep -rs PLANTED "$HOME"; true')).out, "old;beside;");
    const before = await runCheck({ box: { ...spec, projectMode: "throwaway" }, command: "echo new > file && cat file" });
    assert.equal(before.exit, 0, before.tail);
    assert.equal(readFileSync(join(project, "file"), "utf8"), "old;");
  });

  test("a folder that would take too many covers is left out, and the box still starts", async () => {
    const fresh = at("many-home");
    const docs = join(fresh, "Documents");
    for (let i = 0; i < 700; i++) put(join(docs, `n${i}.pem`), "PLANTED");
    put(join(docs, "plain.txt"), "plain;");
    put(join(fresh, "Pictures/a"), "a;");
    const spec = await make("app", join(fresh, "Projects"), [docs]);
    assert.ok(await shown(spec, "Pictures/a"));
    await new Promise((done) => setTimeout(done, 500));
    const ran = await run(spec, 'cat "$HOME/Pictures/a"; ls -A "$HOME/Documents" 2>/dev/null | wc -l');
    assert.equal(ran.out, "a;0\n");
  });

  test("an engine box starts with a drive inside ~/.fx, and nothing else in it changes", async () => {
    const fresh = at("fx-mount-home");
    put(join(fresh, ".fx/mcp.json"), "servers;");
    put(join(fresh, ".fx/kept-elsewhere/file"), "drive;");
    const spec = await make("app", join(fresh, "Projects"));
    const ran = await run({ ...spec, engine: true }, 'cd "$HOME/.fx"; cat mcp.json kept-elsewhere/file; echo x > sessions/saved; echo x > made; (echo changed > mcp.json) 2>/dev/null; true');
    assert.equal(ran.code, 0, ran.out);
    assert.equal(ran.out, "servers;drive;");
    assert.equal(existsSync(join(fresh, ".fx/made")), false);
    assert.equal(readFileSync(join(fresh, ".fx/mcp.json"), "utf8"), "servers;");
    assert.equal(readFileSync(join(fresh, ".fx/sessions/saved"), "utf8"), "x\n");
    assert.ok(boxCommand(spec, ["true"]));
    process.env.HOME = home;
  });
}
