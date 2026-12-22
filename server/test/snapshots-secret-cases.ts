// Secret-looking files: stored only when the project's git tracks them, otherwise shown without contents.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { put, read, repo, run, scratch, setup, stored } from "./snapshots-kit.ts";

const put3 = (dir: string, text: string) => {
  for (const name of [".env", "local.pem", "sub/id_rsa"]) put(dir, name, text + " " + name + "\n");
};

test("secrets that are not stored still show when they are created, changed or deleted", async (t) => {
  const { dir, data, snaps } = setup(t);
  put(dir, ".gitignore", ".env\n");
  put(dir, "a.txt", "a\n");
  const none = await snaps.take(dir);
  put3(dir, "TOPSECRET-one");
  const made = await snaps.take(dir);
  assert.notEqual(made.tree, none.tree);
  assert.deepEqual(made.skipped, []);
  assert.equal((await snaps.take(dir)).tree, made.tree);
  const row = (path: string, status: string) => ({ path, status, added: 0, removed: 0, binary: false, size: 0, hidden: true });
  assert.deepEqual(await snaps.changes(dir, none.tree, made.tree), [row(".env", "added"), row("local.pem", "added"), row("sub/id_rsa", "added")]);

  fs.chmodSync(path.join(dir, "local.pem"), 0);
  fs.utimesSync(path.join(dir, "local.pem"), new Date(2001, 0), new Date(2001, 0));
  const touched = await snaps.take(dir);
  assert.deepEqual(touched.skipped, [], "it is never opened, so unreadable makes no difference");
  assert.deepEqual(await snaps.changes(dir, made.tree, touched.tree), [row("local.pem", "changed")]);
  fs.chmodSync(path.join(dir, "local.pem"), 0o600);
  put(dir, ".env", "TOPSECRET-two, longer\n");
  fs.unlinkSync(path.join(dir, "sub/id_rsa"));
  const after = await snaps.take(dir);
  assert.deepEqual((await snaps.changes(dir, made.tree, after.tree)).map((c) => [c.path, c.status, c.hidden]), [[".env", "changed", true], ["local.pem", "changed", true], ["sub/id_rsa", "deleted", true]]);
  assert.deepEqual((await snaps.diff(dir, made.tree, after.tree, ".env")).lines, [{ t: "hunk", text: "not shown, this file may hold keys" }]);
  assert.equal(await snaps.file(dir, after.tree, ".env"), null);
  assert.doesNotMatch(stored(data), /TOPSECRET/);
});

test("undo, applyTo and patchPlan never write or delete an unstored secret", async (t) => {
  const { dir, snaps } = setup(t);
  put(dir, "old.pem", "mine\n");
  put(dir, "a.txt", "a\n");
  const start = await snaps.take(dir);
  fs.unlinkSync(path.join(dir, "old.pem"));
  put3(dir, "agent");
  put(dir, "a.txt", "b\n");
  const end = await snaps.take(dir);
  const plan = await snaps.patchPlan(dir, end.tree, start.tree);
  assert.deepEqual([plan.write.map((w) => w.path), plan.remove], [["a.txt"], []]);
  const twin = path.join(scratch(t), "twin");
  fs.cpSync(dir, twin, { recursive: true });
  await snaps.applyTo(twin, dir, end.tree, start.tree);
  assert.deepEqual([read(twin, ".env"), fs.existsSync(path.join(twin, "old.pem"))], ["agent .env\n", false]);
  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual(undone.restored, ["a.txt"]);
  assert.deepEqual(undone.kept.map((k) => k.path).sort(), [".env", "local.pem", "old.pem", "sub/id_rsa"]);
  assert.ok(undone.kept.every((k) => k.why === "not shown, this file may hold keys"));
  assert.equal(read(dir, "local.pem"), "agent local.pem\n");
  assert.equal(fs.existsSync(path.join(dir, "old.pem")), false);
});

test("committed test keys are stored like any file; env files never are", async (t) => {
  const { dir, data, snaps } = setup(t);
  repo(dir);
  put(dir, ".gitignore", "forced.key\n");
  put(dir, "fixtures/server.key", "test key\n");
  put(dir, "forced.key", "forced\n");
  put(dir, ".npmrc", "registry=x\n");
  put(dir, ".env", "TOPSECRET\n");
  run(dir, "add", "-f", ".");
  run(dir, "commit", "-qm", "fixtures");
  const start = await snaps.take(dir);
  assert.equal((await snaps.file(dir, start.tree, "forced.key"))?.toString(), "forced\n");
  assert.equal(await snaps.file(dir, start.tree, ".env"), null);
  put(dir, "fixtures/server.key", "edited\n");
  fs.unlinkSync(path.join(dir, ".npmrc"));
  put(dir, ".env", "TOPSECRET changed\n");
  const end = await snaps.take(dir);
  const changes = await snaps.changes(dir, start.tree, end.tree);
  assert.deepEqual(changes.map((c) => [c.path, c.status, !!c.hidden]), [[".env", "changed", true], [".npmrc", "deleted", false], ["fixtures/server.key", "changed", false]]);
  assert.equal((await snaps.diff(dir, start.tree, end.tree, "fixtures/server.key")).additions, 1);
  const undone = await snaps.restore(dir, end.tree, start.tree);
  assert.deepEqual(undone.restored.sort(), [".npmrc", "fixtures/server.key"]);
  assert.equal(read(dir, "fixtures/server.key"), "test key\n");
  assert.doesNotMatch(stored(data), /TOPSECRET/);
});

test("a key that stops or starts being committed changes over without being overwritten", async (t) => {
  const { dir, snaps } = setup(t);
  repo(dir);
  put(dir, "k.pem", "one\n");
  const loose = await snaps.take(dir);
  run(dir, "add", "k.pem");
  const tracked = await snaps.take(dir);
  assert.equal((await snaps.file(dir, tracked.tree, "k.pem"))?.toString(), "one\n");
  run(dir, "rm", "-q", "--cached", "k.pem");
  put(dir, "k.pem", "two\n");
  const again = await snaps.take(dir);
  assert.equal(await snaps.file(dir, again.tree, "k.pem"), null);
  for (const [from, to] of [[tracked.tree, loose.tree], [again.tree, tracked.tree]] as const) {
    assert.deepEqual((await snaps.restore(dir, from, to)).kept.map((k) => k.why), ["not shown, this file may hold keys"]);
  }
  assert.equal(read(dir, "k.pem"), "two\n");
});
