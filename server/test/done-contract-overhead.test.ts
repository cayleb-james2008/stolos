import test from "node:test";
import assert from "node:assert/strict";
import { measureContractOverhead } from "../../scripts/measure-contract-overhead.mjs";

test("done-contract overhead stays under 20% of a typical seeded edit turn", async () => {
  const report = await measureContractOverhead();
  console.log("done-contract overhead: " + JSON.stringify(report));
  assert.ok(report.seededTurns >= 5, "seeded set includes the eval tasks");
  assert.ok(report.tokensPerTurnEstimate.total > 0, "token estimate is reported");
  assert.ok(report.tokensPerTurnEstimate.total < 500, "prompt and contract tokens stay small");
  assert.equal(
    report.over20Pct,
    false,
    "added time is " + report.addedPctOfTypicalEditTurn + "% of a typical edit turn (limit 20%): " + (report.warning || ""),
  );
});
