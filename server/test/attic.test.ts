// Files Git ignores and files too big for a snapshot: losing one is shown, and Undo brings it back.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fixture, skip } from "./run-harness.ts";
import { holdUnstored } from "../src/attic.ts";
import { Snapshots } from "../src/snapshots.ts";
import { KEY_NAMES, ENV_NAMES } from "./secret-names.ts";

type F = Awaited<ReturnType<typeof fixture>>;
const at = (f: F, file: string) => path.join(f.project, file);
const exists = (f: F, file: string) => fs.existsSync(at(f, file));
const ignore = (f: F, ...rules: string[]) => f.put(".gitignore", [".fake-fx/", ...rules, ""].join("\n"));

/** Every turn folder of copies under the data folder. */
function copies(data: string): string[] {
  const shadow = path.join(data, "shadow");
  const found: string[] = [];
  for (const name of fs.existsSync(shadow) ? fs.readdirSync(shadow) : []) {
    if (name.endsWith(".attic")) found.push(...fs.readdirSync(path.join(shadow, name)).map((turn) => path.join(shadow, name, turn)));
  }
  return found;
}

/** What a turn's start protects, without a turn. */
async function held(f: F) {
  const snapshots = new Snapshots(f.data);
  const { tree } = await snapshots.take(f.project);
  const hold = await holdUnstored(snapshots.dataDir, f.project, tree, "turn_x");
  return { hold, names: (hold?.files ?? []).map((x) => x.path) };
}

test("a deleted ignored file is shown, is not 'without changing any files', and Undo brings it back with its mode", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "*.db");
  f.put("app.db", "rows\n");
  fs.chmodSync(at(f, "app.db"), 0o600);
  const { result, turnId } = await f.go({ do: [{ sh: "rm app.db" }] });
  assert.equal(result.word, "UNCHECKED", result.line);
  assert.match(result.line, /^1 file changed/);
  assert.equal(result.undo.ready, true);
  const [file] = f.of("changes")[0].files;
  assert.deepEqual([file.path, file.status, file.kept, file.binary, file.added, file.removed, file.size], ["app.db", "deleted", true, true, 0, 0, 5]);
  assert.equal(file.note, "Deleted. Git ignores this file; Undo brings it back.");
  assert.deepEqual((await f.runs.changes(f.id, turnId)).files.map((x) => x.path), ["app.db"]);
  assert.deepEqual((await f.runs.changes(f.id, "all")).files.map((x) => x.path), ["app.db"]);
  const diff = await f.runs.diff(f.id, turnId, "app.db");
  assert.deepEqual(diff.lines, [{ t: "hunk", text: file.note }]);
  const done = await f.runs.undo(f.id, turnId);
  assert.deepEqual(done, { ok: true, restored: ["app.db"], kept: [] });
  assert.equal(f.read("app.db"), "rows\n");
  assert.equal(fs.statSync(at(f, "app.db")).mode & 0o777, 0o600);
});

test("an ignored folder lost with several files comes back, one file or all", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "data/");
  fs.mkdirSync(at(f, "data/deep"), { recursive: true });
  for (const name of ["data/a", "data/b", "data/deep/c"]) f.put(name, name);
  const { turnId } = await f.go({ do: [{ sh: "rm -r data" }] });
  assert.deepEqual(f.of("changes")[0].files.map((x: any) => x.path).sort(), ["data/a", "data/b", "data/deep/c"]);
  assert.deepEqual((await f.runs.undo(f.id, turnId, "data/deep/c")).restored, ["data/deep/c"]);
  assert.equal(exists(f, "data/a"), false);
  const all = await f.runs.undo(f.id, turnId);
  assert.deepEqual([all.ok, all.restored.sort()], [true, ["data/a", "data/b", "data/deep/c"]]);
  assert.equal(f.read("data/b"), "data/b");
});

test("an ignored file that only changed is not reported, and Undo leaves the newer one", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "*.log");
  f.put("run.log", "old\n");
  const quiet = await f.go({ do: [{ sh: "echo new >> run.log" }] });
  assert.equal(quiet.result.word, "ANSWERED");
  assert.equal(f.of("changes").length, 0);
  assert.deepEqual(copies(f.data), []);
  const { turnId } = await f.go({ do: [{ sh: "echo newer >> run.log; echo x > made.js" }] });
  assert.deepEqual(f.of("changes")[0].files.map((x: any) => x.path), ["made.js"]);
  await f.runs.undo(f.id, turnId);
  assert.equal(f.read("run.log"), "old\nnew\nnewer\n");
});

test("files that come and go with a program are not a loss, unless their database went too", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "*.db*", "*.pid");
  for (const name of ["app.db", "app.db-wal", "app.pid"]) f.put(name, name);
  const quiet = await f.go({ do: [{ sh: "rm app.db-wal app.pid" }] });
  assert.equal(quiet.result.word, "ANSWERED", quiet.result.line);
  f.put("app.db-wal", "wal");
  await f.go({ do: [{ sh: "rm app.db app.db-wal" }] });
  assert.deepEqual(f.of("changes")[0].files.map((x: any) => x.path).sort(), ["app.db", "app.db-wal"]);
});

test("something new at the path is left alone by Undo and named", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "*.db");
  f.put("app.db", "rows\n");
  const { turnId } = await f.go({ do: [{ sh: "rm app.db" }] });
  f.put("app.db", "fresh start\n");
  const done = await f.runs.undo(f.id, turnId);
  assert.deepEqual(done.kept, [{ path: "app.db", why: "something new is there now" }]);
  assert.equal(f.read("app.db"), "fresh start\n");
});

test("a too big file without a copy is shown and Undo says why it cannot", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "*.bin");
  for (const name of ["gone.bin", "big.dat"]) fs.writeFileSync(at(f, name), Buffer.alloc(21 * 1024 * 1024, 1));
  const { turnId } = await f.go({ do: [{ sh: "rm gone.bin; echo more >> big.dat" }] });
  const files = f.of("changes")[0].files.sort((a: any, b: any) => a.path.localeCompare(b.path));
  assert.deepEqual(files.map((x: any) => [x.path, x.status]), [["big.dat", "changed"], ["gone.bin", "deleted"]]);
  const done = await f.runs.undo(f.id, turnId);
  // Where the disk makes free copies both come back; elsewhere both are named.
  if (files[0].kept) {
    assert.deepEqual(done.restored.sort(), ["big.dat", "gone.bin"]);
    assert.equal(fs.statSync(at(f, "big.dat")).size, 21 * 1024 * 1024);
  } else {
    assert.equal(files[1].note, "Deleted. No copy was kept.");
    assert.deepEqual(done.kept.map((k) => k.why), ["no copy was kept of it", "no copy was kept of it"]);
  }
});

test("a too big file changed again after the turn is not put back", { skip }, async (t) => {
  const f = await fixture(t);
  fs.writeFileSync(at(f, "big.dat"), Buffer.alloc(21 * 1024 * 1024, 1));
  const { turnId } = await f.go({ do: [{ sh: "echo more >> big.dat" }] });
  fs.appendFileSync(at(f, "big.dat"), "his own");
  const size = fs.statSync(at(f, "big.dat")).size;
  const done = await f.runs.undo(f.id, turnId);
  assert.equal(done.ok, false);
  assert.equal(fs.statSync(at(f, "big.dat")).size, size);
});

test("a film it made is a changed file, and Undo says it leaves it", { skip }, async (t) => {
  const f = await fixture(t);
  const { result, turnId } = await f.go({ do: [{ sh: "head -c 21000000 /dev/zero > film.mp4" }] });
  assert.equal(result.word, "UNCHECKED", result.line);
  assert.match(result.line, /^1 file changed/);
  const [file] = f.of("changes")[0].files;
  assert.deepEqual([file.path, file.status, file.size, file.kept], ["film.mp4", "added", 21_000_000, false]);
  assert.match(file.note, /^New/);
  assert.equal(result.undo.ready, false, "there is nothing Undo could do");
  const done = await f.runs.undo(f.id, turnId);
  assert.deepEqual([done.restored, done.kept.length, /not removed/.test(done.kept[0]!.why)], [[], 1, true]);
  assert.equal(fs.statSync(at(f, "film.mp4")).size, 21_000_000);
});

test("in a folder with too much in it, a picture that was left out comes back as well", { skip }, async (t) => {
  const f = await fixture(t);
  Object.assign(f.runs.snapshots.limits, { text: 100, total: 100 });
  for (const name of ["changed.png", "gone.png", "same.png"]) f.put(name, name.padEnd(400, "."));
  const { turnId } = await f.go({ do: [{ sh: "echo other > changed.png; rm gone.png; echo x > new.txt" }] });
  const files = f.of("changes")[0].files.sort((a: any, b: any) => a.path.localeCompare(b.path));
  assert.deepEqual(files.map((x: any) => [x.path, x.status, x.kept]), [["changed.png", "changed", true], ["gone.png", "deleted", true], ["new.txt", "added", undefined]]);
  assert.ok(files.slice(0, 2).every((x: any) => /Undo/.test(x.note)));
  const done = await f.runs.undo(f.id, turnId);
  assert.deepEqual([done.kept, done.restored.sort()], [[], ["changed.png", "gone.png", "new.txt"]]);
  assert.deepEqual(["changed.png", "gone.png"].map((name) => f.read(name).slice(0, name.length)), ["changed.png", "gone.png"]);
});

test("secret-looking, dependency and linked files are never copied", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "data/", "linked", "node_modules/", "dist/", ...KEY_NAMES, ...ENV_NAMES);
  const outside = path.join(f.root, "outside");
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "far.txt"), "far");
  for (const dir of ["data/secrets", "data/node_modules", "dist"]) fs.mkdirSync(at(f, dir), { recursive: true });
  for (const name of [...KEY_NAMES, ...ENV_NAMES]) {
    f.put(name, "fake-value");
    f.put("data/" + name, "fake-value");
  }
  for (const name of ["data/secrets/token.txt", "data/node_modules/x.js", "dist/out.js", "data/kept.txt"]) f.put(name, "x");
  fs.symlinkSync(outside, at(f, "data/way"));
  fs.symlinkSync(outside, at(f, "linked"));
  fs.symlinkSync(path.join(outside, "far.txt"), at(f, "data/far"));
  const { names } = await held(f);
  assert.deepEqual(names.filter((n) => !n.startsWith(".fake-fx/")), ["data/kept.txt"]);
  const [dir] = copies(f.data);
  assert.equal(fs.statSync(dir!).mode & 0o777, 0o700);
  for (const name of fs.readdirSync(dir!)) assert.doesNotMatch(fs.readFileSync(path.join(dir!, name), "utf8"), /^(fake-value|far)$/);
});

test("more files than the budget is not a failure", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "data/");
  fs.mkdirSync(at(f, "data"));
  for (let i = 0; i < 5200; i++) f.put("data/" + i, "x");
  const { names } = await held(f);
  assert.ok(names.length > 0 && names.length <= 5000, String(names.length));
});

test("only the last 20 turns with losses keep their copies", async (t) => {
  const f = await fixture(t);
  ignore(f, "*.db");
  const snapshots = new Snapshots(f.data);
  for (let i = 0; i < 23; i++) {
    f.put("app.db", "rows " + i);
    const { tree } = await snapshots.take(f.project);
    const hold = await holdUnstored(snapshots.dataDir, f.project, tree, "turn_" + i);
    fs.rmSync(at(f, "app.db"));
    assert.equal((await hold!.settle([], tree))[0]!.kept, true);
    await new Promise((done) => setTimeout(done, 2));
  }
  assert.deepEqual(copies(f.data).map((dir) => Number(dir.split("_").at(-1))).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 3));
});

test("a turn without losses leaves no copies behind", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "*.db");
  f.put("app.db", "rows\n");
  await f.go({ do: [{ say: "Nothing to do." }] });
  assert.deepEqual(copies(f.data), []);
  assert.deepEqual(fs.readdirSync(path.join(f.data, "shadow")).filter((n) => n.endsWith(".attic")), []);
});

test("each turn keeps its own losses, over a restart, and leftovers of a crash are removed", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "*.db");
  f.put("a.db", "a");
  f.put("b.db", "b");
  const one = await f.go({ do: [{ sh: "rm a.db" }] });
  const two = await f.go({ do: [{ sh: "rm b.db" }] });
  assert.equal(copies(f.data).length, 2);
  const [first] = copies(f.data);
  const left = path.join(path.dirname(first!), "turn_crashed");
  fs.mkdirSync(left);
  fs.writeFileSync(path.join(left, "0"), "x");
  await f.runs.dispose();
  const { runs } = f.make();
  assert.equal(copies(f.data).length, 2);
  assert.equal(fs.existsSync(left), false);
  assert.deepEqual((await runs.undo(f.id, one.turnId)).restored, ["a.db"]);
  assert.equal(exists(f, "b.db"), false);
  assert.deepEqual((await runs.undo(f.id, two.turnId)).restored, ["b.db"]);
  assert.equal(f.read("a.db") + f.read("b.db"), "ab");
});

test("a stopped turn still shows what was lost", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "*.db");
  f.put("app.db", "rows\n");
  const { turnId } = await f.runs.prompt(f.id, f.script({ do: [{ sh: "rm app.db" }, { hang: true }] }));
  await f.until(() => !exists(f, "app.db"), "the delete");
  await f.runs.cancel(f.id);
  await f.until(() => f.of("turn.ended").length, "turn end");
  assert.equal(f.of("result").at(-1).word, "STOPPED");
  assert.equal(f.of("changes")[0].files[0].path, "app.db");
  assert.deepEqual((await f.runs.undo(f.id, turnId)).restored, ["app.db"]);
});

test("Check now after a lost file does not say no files changed", { skip }, async (t) => {
  const f = await fixture(t);
  ignore(f, "*.db");
  f.put("app.db", "rows\n");
  await f.go({ do: [{ sh: "rm app.db" }] });
  await f.runs.check(f.id);
  await f.until(() => f.of("result").length > 1, "the check");
  assert.equal(f.of("result").at(-1).word, "VERIFIED");
});
