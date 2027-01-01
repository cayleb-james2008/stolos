// The list of runs follows what the server says, also where that says less than before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fold } from "../src/lib/fold.ts";
import type { AppState, SessionRec } from "../src/lib/types.ts";

const run = (more: object): SessionRec => ({ id: "a", projectId: "p", title: "Fence", status: "idle", ...more }) as unknown as SessionRec;
const state = (session: SessionRec): AppState => ({ projects: [{ id: "p" }], sessions: [session] }) as unknown as AppState;
const updated = (session: SessionRec) => ({ seq: 1, at: 1, type: "session.updated", data: { session } });

test("a run he has looked at is no longer marked as new", () => {
  const [s] = fold(state(run({ unseen: true, next: "x" })), updated(run({}))).sessions;
  assert.deepEqual([s!.unseen, s!.next, s!.title], [undefined, undefined, "Fence"]);
  assert.equal(fold(state(run({})), updated(run({ unseen: true }))).sessions[0]!.unseen, true);
});
