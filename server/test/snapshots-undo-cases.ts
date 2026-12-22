// Undo and applyTo cases, run through snapshots.test.ts.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Snapshots } from "../src/snapshots.ts";
import { put, read, scratch, setup } from "./snapshots-kit.ts";

test("undo puts back edits, deletions, new files, modes and links", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, "edit.txt", "old\n");
  put(dir, "del/me.txt", "keep me\n");
  put(dir, "run.sh", "#!/bin/sh\n");
  fs.chmodSync(path.join(dir, "run.sh"), 0o755);
  put(dir, "private.txt", "old\n");
  fs.chmodSync(path.join(dir, "private.txt"), 0o600);
  fs.symlinkSync("edit.txt", path.join(dir, "link"));
  put(dir, "shape", "a file\n");
  put(dir, "folder/child.txt", "child\n");
  const start = await snaps.take(dir);

  put(dir, "edit.txt", "new\n");
  put(dir, "private.txt", "new\n");
  fs.rmSync(path.join(dir, "del"), { recursive: true });
  fs.chmodSync(path.join(dir, "run.sh"), 0o644);
  fs.unlinkSync(path.join(dir, "link"));
  fs.symlinkSync("run.sh", path.join(dir, "link"));
  put(dir, "made/deep/file.txt", "new\n");
  fs.unlinkSync(path.join(dir, "shape"));
  put(dir, "shape/inside.txt", "now a folder\n");
  fs.rmSync(path.join(dir, "folder"), { recursive: true });
  put(dir, "folder", "now a file\n");
  const end = await snaps.take(dir);
  assert.deepEqual(end.skipped, []);

  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual(undone.kept, []);
  assert.equal(undone.restored.length, 10);
  assert.equal((await snaps.take(dir)).tree, start.tree);
  assert.equal(fs.existsSync(path.join(dir, "made")), false);
  assert.equal(fs.readlinkSync(path.join(dir, "link")), "edit.txt");
  assert.equal(fs.statSync(path.join(dir, "run.sh")).mode & 0o111, 0o111);
  assert.equal(fs.statSync(path.join(dir, "private.txt")).mode & 0o777, 0o600);
  assert.equal(fs.readdirSync(dir).some((name) => name.startsWith(".stolos-")), false);
  assert.deepEqual((await snaps.restore(dir, end.tree, start.tree)).kept, [], "asking twice changes nothing");
});

test("undo leaves whatever the owner touched after the turn, and says why", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, "edited.txt", "old\n");
  put(dir, "removed.txt", "old\n");
  put(dir, "untouched.txt", "old\n");
  put(dir, "gone.txt", "old\n");
  const start = await snaps.take(dir);
  for (const name of ["edited.txt", "removed.txt", "untouched.txt"]) put(dir, name, "agent\n");
  put(dir, "created.txt", "agent\n");
  fs.unlinkSync(path.join(dir, "gone.txt"));
  const end = await snaps.take(dir);

  put(dir, "edited.txt", "mine\n");
  fs.unlinkSync(path.join(dir, "removed.txt"));
  put(dir, "created.txt", "mine\n");
  put(dir, "gone.txt", "mine\n");
  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual(undone.restored, ["untouched.txt"]);
  assert.deepEqual(Object.fromEntries(undone.kept.map((k) => [k.path, k.why])), {
    "created.txt": "you changed it after this turn",
    "edited.txt": "you changed it after this turn",
    "gone.txt": "something new is there now",
    "removed.txt": "you deleted it after this turn",
  });
  for (const name of ["edited.txt", "created.txt", "gone.txt"]) assert.equal(read(dir, name), "mine\n");
  assert.equal(fs.existsSync(path.join(dir, "removed.txt")), false);
});

test("undo of chosen files only", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, "a", "1");
  put(dir, "b", "1");
  const start = await snaps.take(dir);
  put(dir, "a", "2");
  put(dir, "b", "2");
  const end = await snaps.take(dir);
  assert.deepEqual((await snaps.restore(dir, end.tree, start.tree, ["b"])).restored, ["b"]);
  assert.deepEqual([read(dir, "a"), read(dir, "b")], ["2", "1"]);
});

test("undo never writes through a folder that became a link", async (t) => {
  const { dir, snaps } = setup(t);
  const outside = scratch(t);
  put(dir, "d/f.txt", "old\n");
  const start = await snaps.take(dir);
  put(dir, "d/f.txt", "agent\n");
  const end = await snaps.take(dir);
  put(outside, "f.txt", "agent\n");
  fs.rmSync(path.join(dir, "d"), { recursive: true });
  fs.symlinkSync(outside, path.join(dir, "d"));
  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual(undone.kept, [{ path: "d/f.txt", why: "a folder on the way is now a link" }]);
  assert.equal(read(outside, "f.txt"), "agent\n");
  const linked = await snaps.take(dir);
  assert.deepEqual((await snaps.changes(dir, end.tree, linked.tree)).map((c) => [c.path, c.status]), [["d", "added"], ["d/f.txt", "deleted"]]);
});

test("undo never deletes a file that was ignored before the turn", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, ".gitignore", "local.db\ncache/\n*.log\n");
  put(dir, "local.db", "years of data\n");
  put(dir, "cache/blob", "cached\n");
  put(dir, "logs/old.log", "log\n");
  const start = await snaps.take(dir);
  put(dir, ".gitignore", "");
  put(dir, "logs/new.md", "made by the turn\n");
  const end = await snaps.take(dir);
  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual(undone.kept.map((k) => k.path).sort(), ["cache/blob", "local.db", "logs/old.log"]);
  assert.match(undone.kept[0]!.why, /already there before this turn/);
  assert.deepEqual(undone.restored.sort(), [".gitignore", "logs/new.md"]);
  assert.equal(read(dir, "local.db"), "years of data\n");
});

test("files over 20 MB are listed as skipped and never deleted by undo", async (t) => {
  const { dir, snaps } = setup(t);
  const big = Buffer.alloc(20 * 1024 * 1024 + 1, 1);
  put(dir, "shrinks.bin", big);
  put(dir, "grows.bin", "small\n");
  const start = await snaps.take(dir);
  assert.deepEqual(start.skipped, ["shrinks.bin"]);
  put(dir, "shrinks.bin", "now small\n");
  put(dir, "grows.bin", big);
  const end = await snaps.take(dir);
  assert.deepEqual(end.skipped, ["grows.bin"]);
  assert.deepEqual((await snaps.changes(dir, start.tree, end.tree)).map((c) => [c.path, c.status]), [["grows.bin", "changed"], ["shrinks.bin", "changed"]]);
  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual(undone.kept.map((k) => k.path).sort(), ["grows.bin", "shrinks.bin"]);
  assert.equal(read(dir, "shrinks.bin"), "now small\n");
  assert.equal(fs.statSync(path.join(dir, "grows.bin")).size, big.length);
});

test("a file the owner cannot read is skipped, not fatal", { skip: process.getuid?.() === 0 && "running as root, everything is readable" }, async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, "ok.txt", "ok\n");
  put(dir, "locked.txt", "no\n");
  put(dir, "vault/x.txt", "x\n");
  fs.chmodSync(path.join(dir, "locked.txt"), 0);
  fs.chmodSync(path.join(dir, "vault"), 0);
  try {
    const taken = await snaps.take(dir);
    assert.deepEqual(taken.skipped, ["locked.txt", "vault/"]);
    assert.equal((await snaps.file(dir, taken.tree, "ok.txt"))?.toString(), "ok\n");
  } finally {
    fs.chmodSync(path.join(dir, "vault"), 0o755);
  }
});

test("applyTo and patchPlan turn a copy of the project back into the earlier one", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, "edit.txt", "old\n");
  put(dir, "dead.txt", "back\n");
  put(dir, "tool.sh", "old\n");
  fs.chmodSync(path.join(dir, "tool.sh"), 0o755);
  put(dir, "shape", "file\n");
  const start = await snaps.take(dir);
  put(dir, "edit.txt", "new\n");
  put(dir, "tool.sh", "new\n");
  put(dir, "added/x.txt", "x\n");
  fs.unlinkSync(path.join(dir, "dead.txt"));
  fs.unlinkSync(path.join(dir, "shape"));
  put(dir, "shape/in.txt", "in\n");
  const end = await snaps.take(dir);
  const copy = path.join(scratch(t), "copy");
  fs.cpSync(dir, copy, { recursive: true });

  const plan = await snaps.patchPlan(dir, end.tree, start.tree);
  assert.deepEqual(plan.remove.sort(), ["added/x.txt", "shape/in.txt"]);
  assert.deepEqual(plan.write.map((w) => [w.path, w.mode]).sort(), [["dead.txt", 0o100644], ["edit.txt", 0o100644], ["shape", 0o100644], ["tool.sh", 0o100755]]);
  await snaps.applyTo(copy, dir, end.tree, start.tree);
  assert.equal((await new Snapshots(scratch(t)).take(copy)).tree, start.tree);
  assert.equal((await snaps.take(dir)).tree, end.tree, "the project itself is untouched");
});
