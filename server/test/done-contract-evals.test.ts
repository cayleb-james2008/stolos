import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { runTurnWithApprovals, setupContractEngine } from "./contract-harness.ts";

type EvalTask = {
  id: string;
  description: string;
  command: string;
  prompt: string;
  expectContract: boolean;
  expectedVerdict: string;
};

const tasks = JSON.parse(
  fs.readFileSync(path.join(import.meta.dirname, "fixtures", "done-contract-evals.json"), "utf8"),
) as EvalTask[];

test("the seeded done-contract eval set includes a deliberate no-op regression", () => {
  const noop = tasks.find((t) => t.id === "deliberate-no-op-regression");
  assert.ok(noop, "the eval set must include the deliberate no-op regression task");
  assert.equal(noop.expectedVerdict, "NOT VERIFIED");
  assert.notEqual(noop.expectedVerdict, "VERIFIED");
});

for (const task of tasks) {
  test("seeded eval task " + task.id + " returns " + task.expectedVerdict, async () => {
    const h = setupContractEngine();
    try {
      if (task.id === "deliberate-no-op-regression") fs.writeFileSync(path.join(h.projectDir, "same.txt"), "same\n");
      const { session } = await h.engine.createSession(h.project.id);
      const result = await runTurnWithApprovals(h, session.id, task.prompt);
      assert.equal(result.gate.verdict, task.expectedVerdict, task.description);
      assert.equal(Boolean(result.gate.done_contract), task.expectContract, "contract presence");
      const contractEvents = result.turnEvents.filter((e) => e.type === "done_contract");
      if (task.expectContract) {
        assert.ok(contractEvents.length > 0, "contract event recorded");
        for (const ev of contractEvents) {
          const contract = ev.data.done_contract as { request?: string };
          assert.equal(contract.request, task.prompt, "contract request is the exact turn message");
        }
      } else {
        assert.equal(contractEvents.length, 0, "no contract event for a turn without a contract");
      }
    } finally {
      h.cleanup();
    }
  });
}
