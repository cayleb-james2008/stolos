import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkCommandsForGate, detectDefaultCheck, NO_CHECK_MESSAGE, updatedContract } from "../src/check-run.ts";
import { setupContractEngine, runTurnWithApprovals } from "./contract-harness.ts";
import type { DoneContract, GateResult } from "../src/types.ts";

function gateWithContract(contract: DoneContract): GateResult {
  return {
    verdict: "INCONCLUSIVE",
    source: "ts",
    summary: "No post-edit evidence mapped to: ready.txt exists",
    checks: [],
    edits: [],
    receiptText: "",
    at: 1,
    done_contract: contract,
  };
}

test("default check detection prefers package scripts and reports no check for an empty project", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-detect-check-"));
  try {
    assert.equal(detectDefaultCheck(dir), null);
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ scripts: { build: "vite build", lint: "eslint .", test: "node --test" } }));
    assert.equal(detectDefaultCheck(dir), "npm test");
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ scripts: { lint: "eslint ." } }));
    assert.equal(detectDefaultCheck(dir), "npm run lint");
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ scripts: { other: "echo hi" } }));
    assert.equal(detectDefaultCheck(dir), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a done contract check command takes precedence over the project default", () => {
  const contract: DoneContract = {
    request: "Create ready.txt.",
    criteria: [{ criterion: "ready.txt exists", evidence: { kind: "check", command: "test -f ready.txt" } }],
    recordedAt: 1,
  };
  const info = checkCommandsForGate(gateWithContract(contract), "/missing");
  assert.deepEqual(info, { available: true, commands: ["test -f ready.txt"], sources: ["contract"] });
});

test("updatedContract maps matching check results and keeps baseline", () => {
  const contract: DoneContract = {
    request: "Create ready.txt.",
    criteria: [
      {
        criterion: "ready.txt exists",
        evidence: { kind: "check", command: "test -f ready.txt" },
        baseline: { state: "fail", exitCode: 1, at: 5, eventSeq: 2 },
        result: { state: "missing", exitCode: null, at: null },
      },
    ],
    recordedAt: 1,
  };
  const next = updatedContract(contract, [{ command: "test -f ready.txt", exitCode: 0, passed: true, at: 20, eventSeq: 9 }]);
  assert.equal(next?.criteria[0].result?.state, "pass");
  assert.equal(next?.criteria[0].result?.eventSeq, 9);
  assert.equal(next?.criteria[0].baseline?.eventSeq, 2);
  assert.equal(contract.criteria[0].result?.state, "missing", "the input contract is not mutated");
});

test("Run check on an unchecked edit runs the project default check and updates the proof", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(
      path.join(h.projectDir, "package.json"),
      JSON.stringify({ scripts: { test: "node -e \"process.exit(0)\"" } }),
    );
    const { session } = await h.engine.createSession(h.project.id);
    await h.engine.setConfig(session.id, "mode", "ask");
    const turn = await runTurnWithApprovals(h, session.id, "/long-write");
    assert.equal(turn.gate.verdict, "NEEDS_CHECK");

    const info = h.engine.checkInfo(session.id, turn.turnId);
    assert.equal(info.available, true);
    assert.deepEqual(info.commands, ["npm test"]);
    assert.deepEqual(info.sources, ["project"]);

    const result = await h.engine.runCheck(session.id, turn.turnId);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.gate.verdict, "VERIFIED");
    assert.equal(result.gate.checks.length, 1);
    assert.equal(result.gate.checks[0].command, "npm test");
    assert.equal(result.gate.checks[0].passed, true);
    const seq = result.gate.checks[0].eventSeq;
    assert.ok(seq !== undefined, "the new check has a replay event");
    const logged = h.store.readEvents(session.id);
    assert.equal(logged.find((e) => e.seq === seq)?.type, "tool.update");
    assert.ok(result.gate.evidenceEventIds?.includes(seq!), "the new proof links the check evidence");
    const gates = logged.filter((e) => e.type === "gate" && e.data?.turnId === turn.turnId);
    assert.equal(gates.length, 2, "the turn keeps its proof and gets the updated verdict");
    assert.equal((gates[gates.length - 1].data.result as GateResult).verdict, "VERIFIED");

    fs.writeFileSync(
      path.join(h.projectDir, "package.json"),
      JSON.stringify({ scripts: { test: "node -e \"process.exit(1)\"" } }),
    );
    const failed = await h.engine.runCheck(session.id, turn.turnId);
    assert.equal(failed.ok, true);
    if (!failed.ok) return;
    assert.equal(failed.gate.verdict, "FAILED");
    assert.equal(failed.gate.checks[failed.gate.checks.length - 1].passed, false);
  } finally {
    h.cleanup();
  }
});

test("a turn with no check available reports one clear line and runs nothing", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const turn = await runTurnWithApprovals(h, session.id, "/long-write");
    assert.equal(turn.gate.verdict, "UNPROVEN");
    assert.equal(turn.gate.summary, "No check found, so this edit is unproven.");
    const before = h.store.readEvents(session.id).length;

    const info = h.engine.checkInfo(session.id, turn.turnId);
    assert.equal(info.available, false);
    assert.deepEqual(info.commands, []);
    assert.equal(info.message, NO_CHECK_MESSAGE);

    const result = await h.engine.runCheck(session.id, turn.turnId);
    assert.deepEqual(result, { ok: false, available: false, message: NO_CHECK_MESSAGE });
    assert.equal(h.store.readEvents(session.id).length, before, "no events are written when no check exists");
  } finally {
    h.cleanup();
  }
});

test("a contract turn runs the contract check command first and returns NOT VERIFIED on a failing criterion", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(
      path.join(h.projectDir, "package.json"),
      JSON.stringify({ scripts: { test: "node -e \"process.exit(0)\"" } }),
    );
    const { session } = await h.engine.createSession(h.project.id);
    const turn = await runTurnWithApprovals(h, session.id, "/contract-no-mapping");
    assert.equal(turn.gate.verdict, "INCONCLUSIVE");
    const info = h.engine.checkInfo(session.id, turn.turnId);
    assert.deepEqual(info.commands, ["test -f ready.txt"]);
    assert.deepEqual(info.sources, ["contract"]);

    const result = await h.engine.runCheck(session.id, turn.turnId);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.gate.verdict, "NOT VERIFIED");
    assert.equal(result.gate.done_contract?.criteria[0].result?.state, "fail");
  } finally {
    h.cleanup();
  }
});
