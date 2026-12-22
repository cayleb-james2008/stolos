import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Snapshots } from "../src/snapshots.ts";
import { age, fingerprint, put, read, repo, run, scratch, setup } from "./snapshots-kit.ts";
import "./snapshots-undo-cases.ts";
import "./snapshots-secret-cases.ts";
import "./snapshots-time-cases.ts";
import "./snapshots-big-cases.ts";

test("changes, diff and file between two snapshots, with awkward names", async (t) => {
  const { dir, snaps } = setup(t);
  const names = ["a b.txt", "new\nline.txt", "quo\"te.txt", "ünï ☃.txt", "-dash.txt", "tab\there.txt", "star*.txt"];
  for (const name of names) put(dir, name, "one\n");
  put(dir, "gone.txt", "bye\n");
  put(dir, "bin.dat", Buffer.from([0, 1, 2, 3]));
  const before = await snaps.take(dir);
  for (const name of names) put(dir, name, "one\ntwo\n");
  put(dir, "made/here.txt", "hi\n");
  put(dir, "bin.dat", Buffer.from([0, 9, 9, 9, 9]));
  fs.unlinkSync(path.join(dir, "gone.txt"));
  const after = await snaps.take(dir);
  assert.deepEqual(after.skipped, []);
  const changes = await snaps.changes(dir, before.tree, after.tree);
  assert.deepEqual(changes.map((c) => c.path).sort(), [...names, "bin.dat", "gone.txt", "made/here.txt"].sort());
  const by = (p: string) => changes.find((c) => c.path === p)!;
  for (const name of names) {
    assert.deepEqual(by(name), { path: name, status: "changed", added: 1, removed: 0, binary: false, size: 8 }, name);
    const preview = await snaps.diff(dir, before.tree, after.tree, name);
    assert.deepEqual([preview.additions, preview.deletions, preview.lines.at(-1)], [1, 0, { t: "add", text: "two" }], name);
    assert.equal((await snaps.file(dir, before.tree, name))?.toString(), "one\n", name);
  }
  assert.deepEqual(by("gone.txt"), { path: "gone.txt", status: "deleted", added: 0, removed: 1, binary: false, size: 4 });
  assert.equal(by("made/here.txt").status, "added");
  assert.deepEqual([by("bin.dat").binary, by("bin.dat").size], [true, 5]);
  assert.deepEqual((await snaps.diff(dir, before.tree, after.tree, "bin.dat")).lines, []);
  assert.equal((await snaps.diff(dir, before.tree, after.tree, "made/here.txt")).created, true);
  assert.equal(await snaps.file(dir, before.tree, "made/here.txt"), null);
  assert.equal(await snaps.file(dir, before.tree, "made"), null);
  assert.deepEqual(await snaps.changes(dir, after.tree, after.tree), []);
});

test("a long diff is cut but still counted", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, "long.txt", "");
  const before = await snaps.take(dir);
  put(dir, "long.txt", "x\n".repeat(50));
  const after = await snaps.take(dir);
  const preview = await snaps.diff(dir, before.tree, after.tree, "long.txt", 10);
  assert.deepEqual([preview.lines.length, preview.additions, preview.truncated], [10, 50, true]);
});

test("the same content gives the same tree, and a change is seen even with equal size and time", async (t) => {
  const { dir, snaps } = setup(t);
  const file = path.join(dir, "racy.txt");
  const when = new Date(Math.floor(Date.now() / 1000) * 1000);
  const write = (text: string) => {
    fs.writeFileSync(file, text);
    fs.utimesSync(file, when, when);
  };
  write("aaaa");
  const first = (await snaps.take(dir)).tree;
  for (let i = 0; i < 4; i++) {
    write("bbbb");
    const second = (await snaps.take(dir)).tree;
    assert.notEqual(second, first);
    write("aaaa");
    assert.equal((await snaps.take(dir)).tree, first);
  }
  assert.equal((await snaps.take(dir)).tree, first);
  assert.equal((await new Snapshots(scratch(t)).take(dir)).tree, first);
});

test("the owner's repository is only read: nothing in .git changes, not even a time", async (t) => {
  const { dir, snaps } = setup(t);
  repo(dir);
  put(dir, ".gitignore", "out/\n");
  put(dir, "tracked.txt", "one\n");
  put(dir, "out/forced.txt", "kept in git\n");
  run(dir, "add", "-A");
  run(dir, "add", "-f", "out/forced.txt");
  run(dir, "commit", "-qm", "one");
  put(dir, "staged.txt", "staged\n");
  run(dir, "add", "staged.txt");
  put(dir, "tracked.txt", "dirty\n");
  age(path.join(dir, ".git"));
  const sealed = fingerprint(path.join(dir, ".git"));

  const before = await snaps.take(dir);
  put(dir, "tracked.txt", "again\n");
  put(dir, "out/forced.txt", "changed\n");
  put(dir, "new.txt", "new\n");
  const after = await snaps.take(dir);
  const changes = await snaps.changes(dir, before.tree, after.tree);
  assert.deepEqual(changes.map((c) => c.path), ["new.txt", "out/forced.txt", "tracked.txt"]);
  await snaps.diff(dir, before.tree, after.tree, "tracked.txt");
  await snaps.file(dir, after.tree, "staged.txt");
  await snaps.patchPlan(dir, after.tree, before.tree);
  await snaps.applyTo(scratch(t), dir, after.tree, before.tree);
  await snaps.keep(dir, [before.tree, after.tree]);
  await snaps.restore(dir, after.tree, before.tree);
  assert.deepEqual(fingerprint(path.join(dir, ".git")), sealed);
});

test("works without git, without commits, with a broken index, and in a worktree", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, "a.txt", "a\n");
  const plain = (await snaps.take(dir)).tree;
  repo(dir);
  assert.equal((await snaps.take(dir)).tree, plain);
  put(dir, ".git/index", "garbage");
  assert.equal((await snaps.take(dir)).tree, plain);
  fs.rmSync(path.join(dir, ".git/index"));

  run(dir, "add", "-A");
  run(dir, "commit", "-qm", "one");
  const tree = path.join(scratch(t), "wt");
  run(dir, "worktree", "add", "-q", "-b", "side", tree);
  put(dir, ".git/info/exclude", "hush.txt\n");
  put(tree, "hush.txt", "quiet\n");
  put(tree, "b.txt", "b\n");
  const inside = await snaps.take(tree);
  assert.equal((await snaps.file(tree, inside.tree, "b.txt"))?.toString(), "b\n");
  assert.equal(await snaps.file(tree, inside.tree, "hush.txt"), null);
  assert.equal(await snaps.file(tree, inside.tree, ".git"), null);
});

test("a damaged shadow index or a stale lock is rebuilt", async (t) => {
  const { dir, data, snaps } = setup(t);
  put(dir, "a.txt", "a\n");
  const tree = (await snaps.take(dir)).tree;
  const shadow = path.join(data, "shadow", fs.readdirSync(path.join(data, "shadow"))[0]!);
  put(shadow, "index", "garbage");
  put(shadow, "index.lock", "");
  assert.equal((await snaps.take(dir)).tree, tree);
});

test("ignore rules hold, secrets are never stored, and bytes are never converted", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, ".gitignore", "*.log\n!.env\n!*.pem\n");
  put(dir, ".gitattributes", "*.txt text eol=crlf ident\n*.md binary\n");
  put(dir, "crlf.txt", "a\r\nb\n$Id$\n");
  put(dir, "note.md", "x\n");
  put(dir, "trace.log", "ignored\n");
  put(dir, "node_modules/x/index.js", "dep\n");
  for (const name of [".env", "cert.pem", "sub/id_rsa", ".env.example"]) put(dir, name, "fake\n");
  const first = await snaps.take(dir);
  for (const name of [".env", "cert.pem", "sub/id_rsa", "trace.log", "node_modules/x/index.js"]) assert.equal(await snaps.file(dir, first.tree, name), null, name);
  assert.equal((await snaps.file(dir, first.tree, ".env.example"))?.toString(), "fake\n");
  assert.equal((await snaps.file(dir, first.tree, "crlf.txt"))?.toString(), "a\r\nb\n$Id$\n");
  put(dir, "note.md", "x\ny\n");
  const second = await snaps.take(dir);
  assert.equal((await snaps.changes(dir, first.tree, second.tree))[0]?.binary, false);
});

test("the data folder inside the project is left out", async (t) => {
  const dir = scratch(t);
  const snaps = new Snapshots(path.join(dir, "data"));
  put(dir, "a.txt", "a\n");
  const first = await snaps.take(dir);
  put(dir, "data/notes.txt", "mine\n");
  assert.equal((await snaps.take(dir)).tree, first.tree);
});

test("a repository inside the project counts as ordinary files", async (t) => {
  const { dir, snaps } = setup(t);
  const empty = await snaps.take(dir);
  const inner = path.join(dir, "vendor/lib");
  repo(inner);
  put(inner, ".gitignore", "junk\n");
  put(inner, "junk", "ignored\n");
  put(inner, "src/a.txt", "a\n");
  repo(path.join(inner, "deeper"));
  put(inner, "deeper/d.txt", "d\n");
  const first = await snaps.take(dir);
  assert.deepEqual(first.skipped, []);
  assert.deepEqual((await snaps.changes(dir, empty.tree, first.tree)).map((c) => c.path), ["vendor/lib/.gitignore", "vendor/lib/deeper/d.txt", "vendor/lib/src/a.txt"]);
  put(inner, "src/a.txt", "changed\n");
  put(inner, "src/b.txt", "b\n");
  const second = await snaps.take(dir);
  assert.deepEqual((await snaps.changes(dir, first.tree, second.tree)).map((c) => c.path), ["vendor/lib/src/a.txt", "vendor/lib/src/b.txt"]);
  const undone = await snaps.restore(dir, second.tree, first.tree);
  assert.deepEqual(undone.kept, []);
  assert.equal((await snaps.take(dir)).tree, first.tree);
  assert.equal(read(inner, "junk"), "ignored\n");
});

test("files that change while a snapshot is taken do not fail it", async (t) => {
  const { dir, snaps } = setup(t);
  for (let i = 0; i < 600; i++) put(dir, "bulk/" + i, "content " + i + "\n");
  let busy = true;
  let n = 0;
  const churn = () => {
    if (!busy) return;
    n++;
    for (let i = 0; i < 20; i++) {
      put(dir, "hot/" + i, "x".repeat((n * 997 + i) % 5000));
      if ((n + i) % 3 === 0) fs.rmSync(path.join(dir, "hot/" + i), { force: true });
    }
    setImmediate(churn);
  };
  churn();
  try {
    for (let i = 0; i < 4; i++) assert.match((await snaps.take(dir)).tree, /^[0-9a-f]{40}$/);
  } finally {
    busy = false;
  }
  assert.ok(n > 10, "the writer ran alongside");
  const settled = await snaps.take(dir);
  assert.deepEqual(settled.skipped, []);
  assert.equal(settled.tree, (await new Snapshots(scratch(t)).take(dir)).tree);
});

test("calls for one project queue up instead of fighting over the index", async (t) => {
  const { dir, data, snaps } = setup(t);
  put(dir, "a", "a");
  const all = await Promise.all([snaps.take(dir), snaps.take(dir), new Snapshots(data).take(dir), snaps.take(dir)]);
  assert.equal(new Set(all.map((r) => r.tree)).size, 1);
});

test("keep drops every snapshot not listed", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, "a", "one");
  const one = (await snaps.take(dir)).tree;
  put(dir, "a", "two");
  const two = (await snaps.take(dir)).tree;
  put(dir, "a", "three");
  const three = (await snaps.take(dir)).tree;
  await snaps.keep(dir, [one]);
  assert.equal((await snaps.file(dir, one, "a"))?.toString(), "one");
  assert.equal(await snaps.file(dir, two, "a"), null);
  assert.equal((await snaps.take(dir)).tree, three);
  await snaps.keep(dir, []);
  assert.equal(await snaps.file(dir, one, "a"), null);
  assert.equal((await snaps.take(dir)).tree, three);
  await assert.rejects(snaps.changes(dir, "main", three), /not a snapshot id/);
});
