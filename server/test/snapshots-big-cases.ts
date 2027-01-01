// Files too big to store, alone or together: they still show, and nothing is lost by an undo that has no copy.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { put, read, run, repo, scratch, setup, stored } from "./snapshots-kit.ts";

const MB = 1024 * 1024;
const rows = (list: { path: string; status: string }[]) => list.map((c) => [c.path, c.status]).sort();

test("a file over 20 MB shows when it is made, changed or deleted, and an undo without a copy leaves it", async (t) => {
  const { dir, snaps } = setup(t);
  const big = Buffer.alloc(20 * MB + 1, 1);
  put(dir, "old.bin", big);
  put(dir, "gone.bin", big);
  put(dir, "a.txt", "a\n");
  const start = await snaps.take(dir);
  assert.deepEqual(start.skipped, []);
  assert.equal((await snaps.take(dir)).tree, start.tree);
  put(dir, "film.mp4", big);
  fs.appendFileSync(path.join(dir, "old.bin"), "more");
  fs.unlinkSync(path.join(dir, "gone.bin"));
  const end = await snaps.take(dir);
  const changes = await snaps.changes(dir, start.tree, end.tree);
  assert.deepEqual(rows(changes), [["film.mp4", "added"], ["gone.bin", "deleted"], ["old.bin", "changed"]]);
  assert.deepEqual(changes.map((c) => [c.path, c.binary, c.added, c.removed, c.size]).sort(), [["film.mp4", true, 0, 0, big.length], ["gone.bin", true, 0, 0, big.length], ["old.bin", true, 0, 0, big.length + 4]]);
  assert.ok(changes.every((c) => c.note && !c.kept));
  assert.match((await snaps.diff(dir, start.tree, end.tree, "film.mp4")).lines[0]!.text, /too big to show/i);
  assert.equal(await snaps.file(dir, end.tree, "film.mp4"), null);
  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual([undone.restored, undone.kept.map((k) => k.path).sort()], [[], ["film.mp4", "gone.bin", "old.bin"]]);
  assert.match(undone.kept.find((k) => k.path === "film.mp4")!.why, /not removed/);
  assert.equal(fs.statSync(path.join(dir, "film.mp4")).size, big.length);
});

test("a file that grows over 20 MB or shrinks under it is changed, not new or gone", async (t) => {
  const { dir, snaps } = setup(t);
  const big = Buffer.alloc(20 * MB + 1, 1);
  put(dir, "shrinks.bin", big);
  put(dir, "grows.bin", "small\n");
  const start = await snaps.take(dir);
  put(dir, "shrinks.bin", "now small\n");
  put(dir, "grows.bin", big);
  const end = await snaps.take(dir);
  assert.deepEqual(rows(await snaps.changes(dir, start.tree, end.tree)), [["grows.bin", "changed"], ["shrinks.bin", "changed"]]);
  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual(undone.kept.map((k) => k.path).sort(), ["grows.bin", "shrinks.bin"]);
  assert.equal(read(dir, "shrinks.bin"), "now small\n");
  assert.equal(fs.statSync(path.join(dir, "grows.bin")).size, big.length);
  // Small again: from now on it is stored like any file.
  put(dir, "grows.bin", "back\n");
  const back = await snaps.take(dir);
  assert.equal((await snaps.file(dir, back.tree, "grows.bin"))?.toString(), "back\n");
});

test("a folder with too much in it: code always, then the smallest, and the rest still shows", async (t) => {
  const { dir, data, snaps } = setup(t);
  Object.assign(snaps.limits, { text: 500, total: 1000 });
  for (let i = 0; i < 4; i++) put(dir, "src/" + i + ".ts", "code " + i + "\n" + "x".repeat(480));
  put(dir, "art/small.png", "small".padEnd(300, "s"));
  put(dir, "art/middle.png", "middle".padEnd(600, "m"));
  put(dir, "art/large.png", "LARGE".padEnd(700, "l"));
  put(dir, "data/huge.json", "HUGE".padEnd(5000, "h"));
  const start = await snaps.take(dir);
  assert.deepEqual(start.skipped, []);
  assert.doesNotMatch(stored(data), /LARGE|HUGE/);
  for (const name of ["src/3.ts", "art/small.png", "art/middle.png"]) assert.equal((await snaps.file(dir, start.tree, name))?.toString(), read(dir, name), name);
  assert.equal((await snaps.take(dir)).tree, start.tree, "what stays out must not come in later as if it had changed");

  put(dir, "src/3.ts", "code 3 again\n");
  put(dir, "art/large.png", "LARGE, new".padEnd(710, "l"));
  fs.unlinkSync(path.join(dir, "data/huge.json"));
  put(dir, "art/new.png", "new".padEnd(200, "n"));
  const end = await snaps.take(dir);
  const changes = await snaps.changes(dir, start.tree, end.tree);
  assert.deepEqual(rows(changes), [["art/large.png", "changed"], ["art/new.png", "added"], ["data/huge.json", "deleted"], ["src/3.ts", "changed"]]);
  const by = (name: string) => changes.find((c) => c.path === name)!;
  assert.deepEqual([by("src/3.ts").added, by("art/new.png").note, by("data/huge.json").size], [1, undefined, 5000]);
  assert.ok(by("art/large.png").note && by("data/huge.json").note);
  // It changed, so it is one of the few new things now, and there is room for it.
  assert.equal((await snaps.file(dir, end.tree, "art/large.png"))?.toString(), read(dir, "art/large.png"));
  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual([undone.restored.sort(), undone.kept.map((k) => k.path).sort()], [["art/new.png", "src/3.ts"], ["art/large.png", "data/huge.json"]]);
});

test("too many small pictures are too much as well", async (t) => {
  const { dir, snaps } = setup(t);
  snaps.limits.files = 3;
  for (let i = 0; i < 6; i++) put(dir, i + ".png", "p".repeat(10 + i));
  put(dir, "a.ts", "a\n");
  const { tree } = await snaps.take(dir);
  const kept = await Promise.all([0, 1, 2, 3, 4, 5].map(async (i) => !!(await snaps.file(dir, tree, i + ".png"))));
  assert.deepEqual([kept, !!(await snaps.file(dir, tree, "a.ts"))], [[true, true, true, false, false, false], true]);
});

test("a copy of the project as it was has no big file that came later, and keeps one that only changed", async (t) => {
  const { dir, snaps } = setup(t);
  Object.assign(snaps.limits, { text: 100, total: 100 });
  put(dir, "stays.bin", "one".padEnd(200, "."));
  put(dir, "a.txt", "a\n");
  const start = await snaps.take(dir);
  put(dir, "stays.bin", "two".padEnd(300, "."));
  put(dir, "came.bin", "new".padEnd(300, "."));
  put(dir, "a.txt", "b\n");
  const end = await snaps.take(dir);
  const plan = await snaps.patchPlan(dir, end.tree, start.tree);
  assert.deepEqual([plan.write.map((w) => w.path), plan.remove], [["a.txt"], ["came.bin"]]);
  const twin = path.join(scratch(t), "twin");
  fs.cpSync(dir, twin, { recursive: true });
  await snaps.applyTo(twin, dir, end.tree, start.tree);
  assert.deepEqual([read(twin, "a.txt"), fs.existsSync(path.join(twin, "came.bin")), read(twin, "stays.bin").slice(0, 3)], ["a\n", false, "two"]);
});

test("a big file git tracks is never read from the owner's repository, and one that becomes a folder or a link is no trouble", async (t) => {
  const { dir, snaps } = setup(t);
  Object.assign(snaps.limits, { text: 100, total: 100 });
  repo(dir);
  for (const name of ["one.bin", "two.bin", "three.bin"]) put(dir, name, name.padEnd(200, "."));
  run(dir, "add", ".");
  run(dir, "commit", "-q", "-m", "x");
  const start = await snaps.take(dir);
  for (const name of ["one.bin", "two.bin"]) fs.unlinkSync(path.join(dir, name));
  put(dir, "one.bin/inside.txt", "in\n");
  fs.symlinkSync("three.bin", path.join(dir, "two.bin"));
  const end = await snaps.take(dir);
  assert.deepEqual(rows(await snaps.changes(dir, start.tree, end.tree)), [["one.bin", "deleted"], ["one.bin/inside.txt", "added"], ["two.bin", "changed"]]);
  assert.equal((await snaps.take(dir)).tree, end.tree);
});

test("a folder with far too many files is refused in words, repositories inside it counted too", async (t) => {
  const { dir, data, snaps } = setup(t);
  snaps.limits.names = 5;
  for (const inner of ["one", "two"]) {
    repo(path.join(dir, inner));
    for (let i = 0; i < 4; i++) put(dir, inner + "/" + i + ".txt", "x\n");
  }
  await assert.rejects(snaps.fits(dir), (error: Error & { status?: number }) => error.status === 400 && /too many of them\. Open a folder inside/.test(error.message));
  assert.deepEqual(fs.readdirSync(path.join(data, "shadow")), [], "nothing stays behind for a folder that was refused");
  await assert.rejects(snaps.take(dir), /too many of them/);
  for (let i = 0; i < 9; i++) put(dir, "flat/" + i, "x\n");
  await assert.rejects(snaps.fits(path.join(dir, "flat")), /too many/);
  await snaps.fits(path.join(dir, "one"));
  // A listing that takes too long says the same. With this many files it takes longer than a millisecond on any computer.
  for (let i = 0; i < 2000; i++) put(dir, "many/" + i, "");
  Object.assign(snaps.limits, { names: 100_000, listing: 1 });
  await assert.rejects(snaps.fits(dir), /too many/);
});
