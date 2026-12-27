// Lane 0 additive web event reducer checks (swarm.post, memory.recalled, worktree.ready, intake.spec, wrapup.done).
import test from "node:test";
import assert from "node:assert/strict";
import { reduceEvents } from "../src/lib/run-state.ts";
import type { FleetEvent } from "../src/lib/types.ts";

let seq = 1;
const ev = (type: string, data: Record<string, unknown>): FleetEvent => ({ seq: seq++, at: 1_700_000_000_000 + seq, sessionId: "s1", type, data });

test("additive Lane 0 events populate swarmPosts, memory hindsight, worktree, intakeSpec and wrappedUp", () => {
  seq = 1;
  const s = reduceEvents([
    ev("memory", { project: "stolos", lessons: 2, skills: 1, notes: ["Vault"] }),
    ev("memory.recalled", { hindsight: [{ text: "Keep files <= 300 lines", type: "rule" }], indexStats: { docs: 405, ms: 3 } }),
    ev("worktree.ready", { path: "/home/u/Work/scratch/wt-1", branch: "feat/x", baseRef: "main", dirty: false }),
    ev("intake.spec", { goal: "Ship ACP", qualityBar: "Verified", checks: ["npm test"], verification: "Cold review" }),
    ev("swarm.post", { agent: "verifier", role: "verifier", model: "opus", text: "Checks pass" }),
    ev("wrapup.done", { summary: "Merged proven commits." }),
  ]);
  assert.equal(s.memory?.project, "stolos");
  assert.equal(s.memory?.hindsight?.[0]?.text, "Keep files <= 300 lines");
  assert.equal(s.memory?.indexStats?.docs, 405);
  assert.equal(s.worktree?.branch, "feat/x");
  assert.equal(s.intakeSpec?.goal, "Ship ACP");
  assert.equal(s.swarmPosts.length, 1);
  assert.equal(s.swarmPosts[0]?.agent, "verifier");
  assert.equal(s.wrappedUp, true);
  assert.ok(s.items.some((i) => i.kind === "notice" && i.text === "Merged proven commits."));
});
