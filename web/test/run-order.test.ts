import assert from "node:assert/strict";
import test from "node:test";
import { inOrder, neighbour } from "../src/lib/run-order.ts";

test("previous and next go through the runs as the list shows them, round at the ends", () => {
  const run = (id: string, projectId: string, updatedAt: number, more = {}) => ({ id, projectId, title: id, createdAt: 0, updatedAt, status: "idle" as const, turns: 1, ...more });
  const projects = [{ id: "p1", name: "one", path: "/1", addedAt: 0 }, { id: "p2", name: "two", path: "/2", addedAt: 0 }];
  const sessions = [run("old", "p1", 1), run("new", "p1", 9), run("waits", "p1", 2, { status: "attention" as const }), run("other", "p2", 99), run("loose", "none", 100, { noProject: true })];
  const walk = (step: 1 | -1) => {
    let at: string | null = "waits";
    return [1, 2, 3, 4, 5].map(() => (at = neighbour(projects, sessions, at, step)));
  };
  assert.deepEqual(inOrder(projects, sessions).map((p) => p.id), ["p2", "p1"], "the project he was in last comes first");
  assert.deepEqual(walk(1), ["new", "old", "loose", "other", "waits"]);
  assert.deepEqual(walk(-1), ["other", "loose", "old", "new", "waits"]);
  assert.equal(neighbour(projects, sessions, null, 1), "other");
  assert.equal(neighbour(projects, [], "gone", 1), null);
});
