import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { markEditStarted, parseDoneContractJson, scanAgentContract } from "../src/done-contract.ts";
import type { DoneContract } from "../src/types.ts";
import type { TurnRuntime } from "../src/engine-types.ts";
import { runTurnWithApprovals, setupContractEngine } from "./contract-harness.ts";

const request = "Create ready.txt.";

function turn(overrides: Partial<TurnRuntime> = {}): TurnRuntime {
  return {
    id: "turn_test",
    startedAt: 1,
    userRequest: request,
    edits: [],
    checks: [],
    readOnly: [],
    done: false,
    sessionId: "ses_test",
    contractBuffers: new Map(),
    ...overrides,
  };
}

test("done contract JSON accepts one to three criteria with one exact check or artifact", () => {
  const one = parseDoneContractJson(
    JSON.stringify({ criteria: [{ criterion: "report says ready", check: "grep -qx ready report.txt" }] }),
    request,
    5,
  );
  assert.equal(one.invalid, undefined);
  assert.equal(one.request, request, "request comes from the user's message, not the agent");
  assert.deepEqual(one.criteria[0].evidence, { kind: "check", command: "grep -qx ready report.txt" });

  const artifact = parseDoneContractJson(JSON.stringify({ criteria: [{ criterion: "shot exists", artifact: "shots/app.png" }] }), request, 5);
  assert.equal(artifact.invalid, undefined);
  assert.deepEqual(artifact.criteria[0].evidence, { kind: "artifact", path: "shots/app.png" });

  const three = parseDoneContractJson(
    JSON.stringify({
      criteria: [
        { criterion: "a", check: "one" },
        { criterion: "b", check: "two" },
        { criterion: "c", artifact: "out.txt" },
      ],
    }),
    request,
    5,
  );
  assert.equal(three.criteria.length, 3);
  assert.equal(three.invalid, undefined);
});

test("done contract accepts a criterion label omitted by the model and derives it from the evidence", () => {
  const fromCheck = parseDoneContractJson(JSON.stringify({ criteria: [{ check: "npm test" }] }), request, 5);
  assert.equal(fromCheck.invalid, undefined);
  assert.equal(fromCheck.criteria[0].criterion, "Check passes: npm test");
  assert.deepEqual(fromCheck.criteria[0].evidence, { kind: "check", command: "npm test" });
  const fromArtifact = parseDoneContractJson(JSON.stringify({ criteria: [{ artifact: "shots/app.png" }] }), request, 5);
  assert.equal(fromArtifact.invalid, undefined);
  assert.equal(fromArtifact.criteria[0].criterion, "Artifact exists: shots/app.png");
  const wrongKey = parseDoneContractJson(JSON.stringify({ criteria: [{ check: "npm test", description: "tests pass" }] }), request, 5);
  assert.match(wrongKey.invalid || "", /criterion 1 needs observable text/);
  const strayTag = parseDoneContractJson(
    '{"criteria":[{"criterion":"ready","check":"npm test"}</criteria>',
    request,
    5,
  );
  assert.equal(strayTag.invalid, undefined);
  assert.equal(strayTag.criteria.length, 1);
  assert.equal(strayTag.criteria[0].evidence.kind, "check");
});

test("done contract rejects zero or four criteria, ambiguous evidence, and unsafe artifact paths", () => {
  const cases: Array<[string, unknown]> = [
    ["zero criteria", { criteria: [] }],
    ["four criteria", { criteria: [1, 2, 3, 4].map((n) => ({ criterion: "c" + n, check: "cmd" + n })) }],
    ["both check and artifact", { criteria: [{ criterion: "both", check: "cmd", artifact: "out.txt" }] }],
    ["neither check nor artifact", { criteria: [{ criterion: "none" }] }],
    ["parent traversal", { criteria: [{ criterion: "escape", artifact: "../outside.txt" }] }],
    ["absolute path", { criteria: [{ criterion: "absolute", artifact: "/tmp/outside.txt" }] }],
    ["blank criterion", { criteria: [{ criterion: " ", check: "cmd" }] }],
  ];
  for (const [name, raw] of cases) {
    const parsed = parseDoneContractJson(JSON.stringify(raw), request, 5);
    assert.ok(parsed.invalid, name + " must be invalid");
    assert.equal(parsed.criteria.length, 0, name + " keeps no criteria");
  }
  const empty = parseDoneContractJson(JSON.stringify({ criteria: [{ criterion: "", check: "cmd" }] }), request, 5);
  assert.match(empty.invalid || "", /criterion 1 needs observable text/);
  const badJson = parseDoneContractJson("{not json", request, 5);
  assert.match(badJson.invalid || "", /not valid JSON/);
});

test("contract block can be split across chunks and is accepted only before the first edit", () => {
  const t = turn();
  const full = '<done_contract>{"criteria":[{"criterion":"ready","check":"grep -qx ready report.txt"}]}</done_contract>';
  assert.equal(scanAgentContract(t, "m1", full.slice(0, 25)).found, false);
  const accepted = scanAgentContract(t, "m1", full.slice(25));
  assert.equal(accepted.found, true);
  assert.equal(accepted.late, false);
  assert.equal(accepted.contract?.request, request);
  assert.equal(t.done_contract?.criteria.length, 1);

  const lateTurn = turn({ baselineCaptured: true });
  const late = scanAgentContract(lateTurn, "m2", full);
  assert.equal(late.found, true);
  assert.equal(late.late, true, "a block after the first edit is marked late and kept");
  assert.equal(lateTurn.done_contract?.late, true);
  assert.equal(lateTurn.done_contract?.criteria.length, 1);

  const pendingTurn = turn({ editStarted: true });
  const pending = scanAgentContract(pendingTurn, "m3", full);
  assert.equal(pending.late, true, "a block after a mutation tool started is marked late and kept");
  assert.equal(pendingTurn.done_contract?.late, true);

  const baseTurn = turn({
    done_contract: parseDoneContractJson(
      JSON.stringify({ criteria: [{ criterion: "report says ready", check: "test -f ready.txt" }] }),
      request,
      5,
    ),
  });
  baseTurn.checks.push({ command: "test -f ready.txt", passed: false, exitCode: 1, at: 7 });
  const captured = markEditStarted("/tmp/project", baseTurn, 10);
  assert.equal(baseTurn.editStarted, true);
  assert.equal(captured?.criteria[0].baseline?.state, "fail");
  assert.equal(captured?.criteria[0].baseline?.at, 7);
});

test("a pure question gets no contract and its proof still reaches the gate", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "What is this project?");
    assert.equal(result.gate.verdict, "NO_CHANGES");
    assert.equal(result.gate.done_contract, undefined);
    assert.equal(result.turnEvents.some((e) => e.type === "done_contract"), false);
    assert.doesNotMatch(result.gate.receiptText, /^contract_request /m);
    assert.equal(h.events.some((e) => e.type === "gate" && e.data.turnId === result.turnId), true);
  } finally {
    h.cleanup();
  }
});

test("a bare fs/write_text_file edit captures the contract baseline before writing", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "Create bare-ready.txt via fs and check it.");
    assert.equal(result.gate.verdict, "VERIFIED");
    const criterion = result.gate.done_contract?.criteria[0];
    assert.equal(criterion?.baseline?.state, "fail");
    assert.equal(criterion?.baseline?.at !== null && criterion?.baseline?.at !== undefined, true);
    assert.ok((criterion?.baseline?.at || 0) < result.gate.edits[0].at, "baseline captured before fs write edit");
    assert.equal(criterion?.result?.state, "pass");
    assert.equal(fs.existsSync(path.join(h.projectDir, "bare-ready.txt")), true);
  } finally {
    h.cleanup();
  }
});

test("a verified contract records the user's exact request, pre-edit baseline and post-edit evidence", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, request);
    assert.equal(result.gate.verdict, "VERIFIED");
    const contract = result.gate.done_contract as DoneContract;
    assert.equal(contract.request, request);
    assert.equal(contract.criteria[0].baseline?.state, "fail");
    assert.equal(contract.criteria[0].baseline?.exitCode, 1);
    assert.equal(contract.criteria[0].result?.state, "pass");
    assert.ok((contract.criteria[0].baseline?.at || 0) < result.gate.edits[0].at, "baseline before edit");
    assert.ok((contract.criteria[0].result?.at || 0) > result.gate.edits[0].at, "evidence after edit");
    const contractEvents = result.turnEvents.filter((e) => e.type === "done_contract");
    assert.ok(contractEvents.length >= 2, "contract emitted at acceptance and with baseline/result");
    assert.equal((contractEvents[contractEvents.length - 1].data.done_contract as DoneContract).request, request);
    assert.match(result.gate.receiptText, /^contract_request /m);
    assert.match(result.gate.receiptText, /^criterion 0 check /m);
  } finally {
    h.cleanup();
  }
});

test("a failed baseline check with no numeric exit code still verifies after a passing check", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "Create ready.txt with a failing baseline that has no numeric exit code.");
    assert.equal(result.gate.verdict, "VERIFIED");
    assert.equal(result.gate.done_contract?.criteria[0].baseline?.state, "fail");
    assert.equal(result.gate.done_contract?.criteria[0].baseline?.exitCode, 1);
    assert.equal(result.gate.done_contract?.criteria[0].result?.state, "pass");
  } finally {
    h.cleanup();
  }
});

test("a bad patch that passes a generic check but fails the real criterion is NOT VERIFIED", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "Create ready.txt and run node --test.");
    assert.equal(result.gate.verdict, "NOT VERIFIED");
    assert.equal(result.gate.done_contract?.criteria[0].result?.state, "fail");
    const generic = result.gate.checks.find((c) => c.command === "node --test");
    assert.ok(generic && generic.passed, "generic check passed");
    assert.equal(fs.existsSync(path.join(h.projectDir, "ready.txt")), false);
  } finally {
    h.cleanup();
  }
});

test("an artifact criterion captures a pre-edit baseline and verifies a changed artifact", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "Create shot.png.");
    assert.equal(result.gate.verdict, "VERIFIED");
    const criterion = result.gate.done_contract?.criteria[0];
    assert.equal(criterion?.baseline?.state, "absent");
    assert.equal(criterion?.result?.state, "pass");
    assert.ok((criterion?.baseline?.at || 0) < result.gate.edits[0].at);
  } finally {
    h.cleanup();
  }
});

test("a missing baseline returns INCONCLUSIVE, never VERIFIED", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "Create ready.txt without a baseline check.");
    assert.equal(result.gate.verdict, "INCONCLUSIVE");
    assert.equal(result.gate.done_contract?.criteria[0].baseline?.state, "missing");
    assert.equal(result.gate.done_contract?.criteria[0].result?.state, "pass");
  } finally {
    h.cleanup();
  }
});

test("a post-edit generic check does not map to the contract criterion and returns INCONCLUSIVE", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "Create ready.txt but only run node --test after editing.");
    assert.equal(result.gate.verdict, "INCONCLUSIVE");
    assert.equal(result.gate.done_contract?.criteria[0].result?.state, "missing");
    assert.ok(result.gate.checks.some((c) => c.command === "node --test" && c.passed));
  } finally {
    h.cleanup();
  }
});

test("a deliberate no-op with a contract is NOT VERIFIED while legacy no-op stays NO CHANGES", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(path.join(h.projectDir, "same.txt"), "same\n");
    const { session } = await h.engine.createSession(h.project.id);
    const contracted = await runTurnWithApprovals(h, session.id, "Keep same.txt as it is.");
    assert.equal(contracted.gate.verdict, "NOT VERIFIED");
    assert.equal(contracted.gate.edits.length, 0);
    assert.ok(contracted.gate.done_contract, "contract stays on the record");
    const legacy = await runTurnWithApprovals(h, session.id, "/noop-write");
    assert.equal(legacy.gate.verdict, "NO_CHANGES");
    assert.equal(legacy.gate.done_contract, undefined);
  } finally {
    h.cleanup();
  }
});

test("an invalid contract shows a neutral note, logs the parse error, and Run check verifies the edit", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(
      path.join(h.projectDir, "package.json"),
      JSON.stringify({ scripts: { test: "node -e \"process.exit(0)\"" } }),
    );
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "/contract-invalid");
    assert.equal(result.gate.verdict, "NEEDS_CHECK");
    assert.equal(result.gate.summary, "Edit applied. The model's check plan was unusable.");
    assert.equal(/criterion|JSON/.test(result.gate.summary), false, "the parse error stays out of the user summary");
    assert.match(result.gate.done_contract?.invalid || "", /criterion 1 needs observable text/);
    const contractEvent = result.turnEvents.find((e) => e.type === "done_contract");
    assert.ok(contractEvent, "the invalid contract is kept in the record");
    assert.match(result.gate.receiptText, /^contract_invalid .*criterion%201%20needs%20observable%20text/m);
    assert.equal(result.gate.edits.length, 1);

    const info = h.engine.checkInfo(session.id, result.turnId);
    assert.equal(info.available, true);
    assert.deepEqual(info.commands, ["npm test"]);
    assert.deepEqual(info.sources, ["project"]);
    const checked = await h.engine.runCheck(session.id, result.turnId);
    assert.equal(checked.ok, true);
    if (!checked.ok) return;
    assert.equal(checked.gate.verdict, "VERIFIED");
    assert.equal(checked.gate.checks.length, 1);
    assert.match(checked.gate.receiptText, /^contract_invalid /m, "Run check keeps the debug record");
    assert.ok(checked.gate.evidenceEventIds?.includes(checked.gate.checks[0].eventSeq!), "replay evidence stays linked");
  } finally {
    h.cleanup();
  }
});

test("a malformed contract block that arrives late also gets the neutral note and Run check", async () => {
  const h = setupContractEngine();
  try {
    fs.writeFileSync(
      path.join(h.projectDir, "package.json"),
      JSON.stringify({ scripts: { test: "node -e \"process.exit(0)\"" } }),
    );
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "/late-invalid-contract");
    assert.equal(result.gate.verdict, "NEEDS_CHECK");
    assert.equal(result.gate.summary, "Edit applied. The model's check plan was unusable.");
    assert.match(result.gate.done_contract?.invalid || "", /criterion 1 needs observable text/);
    assert.match(result.gate.receiptText, /^contract_invalid /m);
    assert.equal(result.turnEvents.some((e) => e.type === "notice" && /Done contract ignored/.test(String(e.data.text))), false);
    const checked = await h.engine.runCheck(session.id, result.turnId);
    assert.equal(checked.ok, true);
    if (!checked.ok) return;
    assert.equal(checked.gate.verdict, "VERIFIED");
  } finally {
    h.cleanup();
  }
});

test("a successful outside-workspace delete is DONE and its receipt names the one-way approval", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "/outside-delete");
    assert.equal(result.gate.verdict, "DONE");
    assert.equal(result.gate.summary, "Done and recorded, nothing to check.");
    assert.equal(result.gate.edits.length, 1);
    assert.equal(result.gate.edits[0].kind, "shell");
    assert.equal(result.gate.checks.length, 0);
    assert.match(result.gate.receiptText, /^approval edit 0 user_approval one-way Shell%20delete%20cannot%20be%20undone/m);
    assert.match(result.gate.receiptText, /^edit \d+ - shell 0 ok /m);
    assert.match(result.gate.receiptText, /^evidence_ledger v1$/m, "the receipt and replay ledger stay intact");
    assert.match(result.gate.receiptText, /^evidence_ref edit 0 /m);
    assert.match(result.gate.receiptText, /^evidence_ref edit_approval 0 /m);
    assert.equal((result.gate.evidenceEventIds || []).length, 2, "edit and approval events resolve for replay");
    assert.equal(result.turnEvents.some((e) => e.type === "permission.resolved" && e.data.doorClass === "one-way"), true);
    const contractEvent = result.turnEvents.find((e) => e.type === "gate" && e.data.turnId === result.turnId);
    assert.ok(contractEvent, "the gate event is written");
    const again = await h.engine.runCheck(session.id, result.turnId);
    assert.equal(again.ok, false, "nothing to run for a one-way delete turn");
  } finally {
    h.cleanup();
  }
});

test("an approved outside delete whose command fails ends NOT VERIFIED and names the failure", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "/outside-delete-fail");
    assert.equal(result.gate.verdict, "NOT VERIFIED");
    assert.match(result.gate.summary, /^The command `rm -- \.\.\/outside-keep\.txt[^`]*` failed\. The edit is still applied\.$/);
    assert.equal(result.gate.edits.length, 1);
    assert.equal(result.gate.edits[0].kind, "shell");
    assert.equal(result.gate.edits[0].exitCode, 1);
    assert.equal(result.gate.edits[0].outcome, "failed");
    assert.match(result.gate.receiptText, /^edit \d+ - shell 1 failed rm%20--%20\.\.\/outside-keep\.txt/m);
    assert.match(result.gate.receiptText, /^approval edit 0 user_approval one-way Shell%20delete/m);
    assert.match(result.gate.receiptText, /^evidence_ledger v1$/m);
  } finally {
    h.cleanup();
  }
});

test("a contract that arrives after the edit is used and the turn reaches VERIFIED", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "/late-valid-contract");
    assert.equal(result.gate.verdict, "VERIFIED");
    assert.equal(result.gate.done_contract?.late, true);
    assert.equal(result.gate.done_contract?.criteria[0]?.result?.state, "pass");
    assert.ok(result.gate.checks.some((c) => c.command === "test -f late-ready.txt" && c.passed && c.exitCode === 0));
    assert.match(result.gate.receiptText, /^contract_late yes$/m);
    assert.match(result.gate.receiptText, /^check \d+ pass 0 test -f late-ready\.txt$/m);
    assert.equal(result.turnEvents.some((e) => e.type === "notice" && /Done contract ignored/.test(String(e.data.text))), false);
  } finally {
    h.cleanup();
  }
});

test("mixed edits plus a one-way delete with no check ends DONE with the approval named", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "Edit one file, then delete an outside file, then run an unknown shell command.");
    assert.equal(result.gate.verdict, "DONE");
    assert.equal(result.gate.summary, "Done and recorded, nothing to check.");
    const approvals = result.gate.receiptText.split("\n").filter((l) => l.startsWith("approval edit ") && l.includes(" one-way "));
    assert.equal(approvals.length, 2, "the outside delete and unknown shell approvals are named");
    assert.ok(approvals.some((l) => l.includes("Deletes%20outside")));
    assert.ok(approvals.some((l) => l.includes("Shell%20command%20cannot%20be%20classified")));
  } finally {
    h.cleanup();
  }
});

test("a successful reversible shell write with no check ends the neutral NEEDS_CHECK state", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "/shell-write");
    assert.equal(result.gate.verdict, "UNPROVEN");
    assert.equal(result.gate.summary, "No check found, so this edit is unproven.");
    assert.match(result.gate.receiptText, /^edit \d+ - shell 0 ok echo%20hi%20%3E%20created\.txt$/m);
    assert.match(result.gate.receiptText, /^approval edit 0 auto_approval reversible Writes%20files%20inside%20the%20workspace/m);
    assert.match(result.gate.receiptText, /^check_available no$/m);
  } finally {
    h.cleanup();
  }
});

test("a successful unknown shell command with no check ends the neutral DONE state", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "/unknown-shell");
    assert.equal(result.gate.verdict, "DONE");
    assert.equal(result.gate.summary, "Done and recorded, nothing to check.");
    assert.equal(result.gate.edits.length, 1);
    assert.equal(result.gate.edits[0].kind, "shell");
    assert.equal(result.gate.edits[0].exitCode, 0);
    assert.equal(result.gate.edits[0].outcome, "ok");
    assert.match(result.gate.receiptText, /^edit \d+ - shell 0 ok python3%20mystery\.py$/m);
    assert.match(result.gate.receiptText, /^approval edit 0 user_approval one-way Shell%20command%20cannot%20be%20classified/m);
  } finally {
    h.cleanup();
  }
});

test("a turn without a contract keeps the legacy verified proof unchanged", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "write hello and check it");
    assert.equal(result.gate.verdict, "VERIFIED");
    assert.equal(result.gate.done_contract, undefined);
    assert.equal(result.turnEvents.some((e) => e.type === "done_contract"), false);
    assert.doesNotMatch(result.gate.receiptText, /^contract_request /m);
  } finally {
    h.cleanup();
  }
});
