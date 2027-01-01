// A run that ended while he was elsewhere says so until he opens it.
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip } from "./run-harness.ts";

test("work that ends leaves the run unseen until he has it in front of him, without moving it", { skip }, async (t) => {
  const f = await fixture(t);
  assert.ok(!f.store.getSession(f.id)!.unseen);
  await f.go("Hello.");
  const { unseen, updatedAt } = f.store.getSession(f.id)!;
  assert.equal(unseen, true);
  await new Promise((done) => setTimeout(done, 5));
  f.runs.seen(f.id);
  assert.deepEqual([f.store.getSession(f.id)!.unseen, f.store.getSession(f.id)!.updatedAt], [false, updatedAt]);
  const told = f.events.filter((e) => e.type === "session.updated").at(-1)!.data as { session: { unseen: boolean } };
  assert.equal(told.session.unseen, false);
  await f.go("Again.");
  assert.equal(f.store.getSession(f.id)!.unseen, true);
});
