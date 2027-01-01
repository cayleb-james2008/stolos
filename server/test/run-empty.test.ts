// Runs he asked for and never used do not pile up: the old ones go when Stolos starts.
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip } from "./run-harness.ts";

const DAY = 86_400_000;

test("a run that was never used goes when Stolos starts; one he used, named or just made stays", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("Say hello.");
  const make = async () => (await f.runs.create(f.projectId)).session.id;
  const [old, named, young] = [await make(), await make(), await make()];
  await f.runs.rename(named, "For later");
  for (const id of [f.id, old, named]) f.store.updateSession(id, { updatedAt: Date.now() - 2 * DAY });
  await f.runs.dispose();
  const again = f.make();
  await again.runs.recovered;
  // A younger one may hold words typed on a screen that stayed open while Stolos restarted.
  assert.deepEqual(again.store.listSessions().map((s) => s.id).sort(), [f.id, named, young].sort());
  await again.runs.dispose();
});
