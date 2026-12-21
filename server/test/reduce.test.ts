import test from "node:test";
import assert from "node:assert/strict";
import { activePermission, reduceEvents } from "../../web/src/lib/reduce.ts";
import { grantCardCopy } from "../../web/src/lib/grant-copy.ts";
import type { MessageItem, PlanItem, ProofItem } from "../../web/src/lib/reduce.ts";
import type { FleetEvent, GateResult, ToolState } from "../../web/src/lib/types.ts";

// Direct pins for the transcript reducer's current behaviour (architect slice S4).
// These tests record what reduceEvents does today, before any refactor; where a
// paraphrased expectation and the source disagree, the source wins (see the
// message.delta tests below).

const ev = (seq: number, type: string, data: Record<string, unknown>): FleetEvent => ({
  seq,
  at: seq * 10,
  sessionId: "s1",
  type,
  data,
});

const gateResult = (verdict: GateResult["verdict"]): GateResult => ({
  verdict,
  source: "ts",
  summary: "summary",
  checks: [],
  edits: [],
  receiptText: "fleet-gate-receipt v1",
  at: 999,
});

const messages = (events: FleetEvent[]): MessageItem[] =>
  reduceEvents(events).items.filter((it): it is MessageItem => it.kind === "message");

const proofs = (events: FleetEvent[]): ProofItem[] =>
  reduceEvents(events).items.filter((it): it is ProofItem => it.kind === "proof");

test("permission.request sets a pending permission and records its tool", () => {
  const tool: ToolState = { toolCallId: "tc1", name: "write_file", kind: "edit", status: "pending" };
  const options = [{ optionId: "allow_once", name: "Allow once", kind: "allow_once" }];
  const t = reduceEvents([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "permission.request", { requestId: "r1", toolCallId: "tc1", tool, options }),
  ]);
  assert.equal(t.permissions.length, 1);
  assert.equal(t.permissions[0].requestId, "r1");
  assert.equal(t.permissions[0].sessionId, "s1");
  assert.equal(t.permissions[0].toolCallId, "tc1");
  assert.deepEqual(t.permissions[0].options, options);
  assert.equal(activePermission(t)?.requestId, "r1");
  assert.deepEqual(t.tools["tc1"], tool);
});

test("permission.resolved records a policy label when present and keeps old records replayable", () => {
  const pendingOld = reduceEvents([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "permission.request", { requestId: "r-old", options: [] }),
    ev(3, "permission.resolved", { requestId: "r-old", optionId: "allow_once", cancelled: false }),
  ]);
  assert.deepEqual(pendingOld.permissions, []);
  assert.equal(pendingOld.lastPolicy, null, "legacy record without source/hash leaves no label");

  const withRattle = reduceEvents([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "permission.request", { requestId: "r1", options: [] }),
    ev(3, "permission.resolved", {
      requestId: "r1",
      optionId: "allow_once",
      cancelled: false,
      source: "rattle",
      policyHash: "0123456789abcdef",
    }),
  ]);
  assert.deepEqual(withRattle.permissions, []);
  assert.deepEqual(withRattle.lastPolicy, {
    source: "rattle",
    policyHash: "0123456789abcdef",
    requestId: "r1",
    at: 30,
  });

  const withMirror = reduceEvents([
    ev(1, "permission.request", { requestId: "r2", options: [] }),
    ev(2, "permission.resolved", { requestId: "r2", optionId: "allow_once", cancelled: false, source: "ts" }),
  ]);
  assert.deepEqual(withMirror.lastPolicy, { source: "ts", requestId: "r2", at: 20 });
  assert.equal("policyHash" in (withMirror.lastPolicy || {}), false);
});

test("permission.request keeps optional door fields and old stored events without them", () => {
  const withDoor = reduceEvents([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "permission.request", {
      requestId: "r-new",
      options: [],
      doorClass: "reversible",
      doorReason: "Edits a workspace file; a snapshot is saved before the write.",
      reversibleFiles: ["a.txt", "b.txt", 7],
      grantCovers: { edits: true, checks: true, shellWrites: true },
    }),
  ]);
  assert.equal(withDoor.permissions[0].doorClass, "reversible");
  assert.equal(withDoor.permissions[0].doorReason, "Edits a workspace file; a snapshot is saved before the write.");
  assert.deepEqual(withDoor.permissions[0].reversibleFiles, ["a.txt", "b.txt"]);
  assert.deepEqual(withDoor.permissions[0].grantCovers, { edits: true, checks: true, shellWrites: true });

  const checkOnly = reduceEvents([
    ev(1, "permission.request", {
      requestId: "r-check",
      options: [],
      doorClass: "reversible",
      doorReason: "Runs a check command; no external effect.",
      grantCovers: { edits: false, checks: true, shellWrites: false, checkCommands: ["npm test", 7] },
    }),
  ]);
  assert.deepEqual(checkOnly.permissions[0].grantCovers, {
    edits: false,
    checks: true,
    shellWrites: false,
    checkCommands: ["npm test"],
  });

  const oneWay = reduceEvents([
    ev(1, "permission.request", {
      requestId: "r-one",
      options: [],
      doorClass: "one-way",
      doorReason: "Deletes outside the workspace; it cannot be undone from Stolos.",
    }),
  ]);
  assert.equal(oneWay.permissions[0].doorClass, "one-way");
  assert.equal(oneWay.permissions[0].reversibleFiles, undefined);

  const legacy = reduceEvents([ev(1, "permission.request", { requestId: "r-old", options: [] })]);
  assert.equal(legacy.permissions[0].doorClass, undefined);
  assert.equal(legacy.permissions[0].doorReason, undefined);
  assert.equal(legacy.permissions[0].reversibleFiles, undefined);
  assert.equal(legacy.permissions[0].grantCovers, undefined);
});

test("grant card copy follows the turn scope and never says edits for a check-only turn", () => {
  const edit = grantCardCopy({ edits: true, checks: true, shellWrites: true });
  assert.equal(edit.label, "Approve reversible edits for this turn");
  assert.equal(edit.coverage, "Covers reversible edits, checks, and inside-workspace shell writes with an undo snapshot for the rest of this turn.");
  assert.equal(edit.enterHint, "Enter approves reversible edits for this turn. Escape rejects. Files stay untouched on reject.");
  assert.deepEqual(grantCardCopy(undefined), edit, "old stored events keep today's wording");

  const one = grantCardCopy({ edits: false, checks: true, shellWrites: false, checkCommands: ["npm test"] });
  assert.equal(one.label, "Approve check commands for this turn");
  assert.equal(one.coverage, "Covers this check command and any later check commands or reversible steps in this turn: npm test.");
  assert.equal(one.enterHint, "Enter approves check commands for this turn. Escape rejects. Files stay untouched on reject.");
  assert.equal(/edit/i.test([one.label, one.coverage, one.enterHint].join(" ")), false);

  const many = grantCardCopy({ edits: false, checks: true, shellWrites: false, checkCommands: ["node --test", "npm test", "npm test"] });
  assert.equal(many.label, "Approve check commands for this turn");
  assert.equal(many.coverage, "Covers these check commands and any later check commands or reversible steps in this turn: node --test, npm test.");
  assert.equal(/edit/i.test([many.label, many.coverage, many.enterHint].join(" ")), false);
});

test("turn.ended clears pending permissions and ends the turn", () => {
  const running = reduceEvents([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "permission.request", { requestId: "r1", toolCallId: "tc1", options: [] }),
  ]);
  assert.equal(running.running, true);
  assert.equal(running.turnId, "T1");
  assert.equal(running.permissions.length, 1);

  const ended = reduceEvents([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "permission.request", { requestId: "r1", toolCallId: "tc1", options: [] }),
    ev(3, "turn.ended", { stopReason: "end_turn", usage: { totalTokens: 42 } }),
  ]);
  assert.deepEqual(ended.permissions, []);
  assert.equal(ended.running, false);
  assert.equal(ended.stopReason, "end_turn");
  assert.deepEqual(ended.lastTurnUsage, { totalTokens: 42 });
  // Current behaviour: turn.ended does not clear the last turnId.
  assert.equal(ended.turnId, "T1");
});

test("gate event without turnId still produces a proof item (legacy replay)", () => {
  const result = gateResult("VERIFIED");
  const t = reduceEvents([ev(1, "gate", { result })]);
  const items = proofs([ev(1, "gate", { result })]);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "proof");
  assert.equal(items[0].id, "g:1");
  assert.equal(items[0].turnId, null);
  assert.deepEqual(items[0].gate, result);
  assert.equal(items[0].at, 10, "event time wins over the receipt time");
  assert.deepEqual(t.gate, result);
});

test("gate events with distinct turnIds produce separate proof items in order", () => {
  const events = [
    ev(1, "gate", { result: gateResult("VERIFIED"), turnId: "T1" }),
    ev(2, "gate", { result: gateResult("NEEDS_CHECK"), turnId: "T2" }),
    ev(3, "gate", { result: gateResult("FAILED"), turnId: "T3" }),
  ];
  const items = proofs(events);
  assert.deepEqual(
    items.map((p) => p.turnId),
    ["T1", "T2", "T3"],
  );
  assert.deepEqual(
    items.map((p) => p.gate.verdict),
    ["VERIFIED", "NEEDS_CHECK", "FAILED"],
  );
  assert.deepEqual(
    items.map((p) => p.id),
    ["g:1", "g:2", "g:3"],
  );
  // The header-level gate tracks the latest verdict.
  assert.equal(reduceEvents(events).gate?.verdict, "FAILED");
});

test("done_contract events replay and old gate records without a contract still load", () => {
  const contract = {
    request: "Write hello",
    criteria: [{ criterion: "hello exists", evidence: { kind: "check" as const, command: "test -f hello.txt" } }],
    recordedAt: 5,
  };
  const newGate = { ...gateResult("NOT VERIFIED"), done_contract: contract };
  const t = reduceEvents([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "done_contract", { turnId: "T1", done_contract: contract }),
    ev(3, "gate", { turnId: "T1", result: newGate }),
  ]);
  assert.equal(t.done_contract?.request, "Write hello");
  assert.equal(t.gate?.verdict, "NOT VERIFIED");
  assert.equal(proofs([ev(3, "gate", { turnId: "T1", result: newGate })])[0].gate.done_contract?.request, "Write hello");

  const old = reduceEvents([ev(1, "turn.started", { turnId: "T0" }), ev(2, "gate", { result: gateResult("VERIFIED") })]);
  assert.equal(old.done_contract, null, "old logs have no contract");
  assert.equal(old.gate?.verdict, "VERIFIED");
  const reset = reduceEvents([ev(1, "done_contract", { done_contract: contract }), ev(2, "turn.started", { turnId: "T2" })]);
  assert.equal(reset.done_contract, null, "a new turn clears the previous contract");
});

test("consecutive message.delta events merge into one message with concatenated text", () => {
  const items = messages([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "message.delta", { role: "agent", messageId: "m1", text: "Hel" }),
    ev(3, "message.delta", { role: "agent", messageId: "m1", text: "lo" }),
    ev(4, "message.delta", { role: "agent", messageId: "m1", text: "!" }),
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].text, "Hello!");
  assert.equal(items[0].id, "m:T1:m1");
  assert.equal(items[0].role, "agent");
  assert.equal(items[0].messageId, "m1");
  assert.equal(items[0].at, 20, "the merged item keeps the first delta's time");
});

test("a non-delta in between breaks the run when the next delta starts a new message", () => {
  const t = reduceEvents([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "message.delta", { role: "agent", messageId: "m1", text: "Hel" }),
    ev(3, "notice", { text: "mid", tone: "info" }),
    ev(4, "message.delta", { role: "agent", messageId: "m2", text: "lo" }),
  ]);
  assert.deepEqual(
    t.items.map((it) => it.kind),
    ["message", "notice", "message"],
  );
  const msgs = t.items.filter((it): it is MessageItem => it.kind === "message");
  assert.deepEqual(
    msgs.map((m) => m.text),
    ["Hel", "lo"],
  );
});

test("a turn boundary in between breaks the run for a reused messageId", () => {
  // Streamed ids are scoped by turn, so the same messageId in a new turn is a new item.
  const items = messages([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "message.delta", { role: "agent", messageId: "m1", text: "Hel" }),
    ev(3, "turn.started", { turnId: "T2" }),
    ev(4, "message.delta", { role: "agent", messageId: "m1", text: "lo" }),
  ]);
  assert.deepEqual(
    items.map((m) => m.id),
    ["m:T1:m1", "m:T2:m1"],
  );
  assert.deepEqual(
    items.map((m) => m.text),
    ["Hel", "lo"],
  );
});

test("message.delta updates the earlier item for the same messageId even across a notice", () => {
  // Current behaviour, pinned as-is: merging is by (turnId, messageId) id, not by
  // adjacency, so a same-id delta after an intervening notice appends to the
  // earlier item in place instead of starting a new one after the notice.
  const t = reduceEvents([
    ev(1, "turn.started", { turnId: "T1" }),
    ev(2, "message.delta", { role: "agent", messageId: "m1", text: "Hel" }),
    ev(3, "notice", { text: "mid", tone: "info" }),
    ev(4, "message.delta", { role: "agent", messageId: "m1", text: "lo" }),
  ]);
  assert.deepEqual(
    t.items.map((it) => it.kind),
    ["message", "notice"],
  );
  const first = t.items[0];
  assert.equal(first.kind, "message");
  if (first.kind === "message") assert.equal(first.text, "Hello");
});

test("user.message with images keeps image blocks on the message item", () => {
  const items = messages([
    ev(1, "user.message", {
      text: "look at this",
      images: [
        { mimeType: "IMAGE/PNG", data: "aGVsbG8=", name: "shot.png" },
        { mimeType: "image/jpeg", data: "d29ybGQ=" },
      ],
    }),
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].role, "user");
  assert.equal(items[0].text, "look at this");
  assert.deepEqual(items[0].images, [
    { mimeType: "image/png", data: "aGVsbG8=", name: "shot.png" },
    { mimeType: "image/jpeg", data: "d29ybGQ=" },
  ]);
});

test("user.message drops images that are not allowed image payloads", () => {
  const items = messages([
    ev(1, "user.message", {
      text: "mixed",
      images: [
        { mimeType: "text/plain", data: "aGVsbG8=" },
        { mimeType: "image/gif", data: "!!!not-base64!!!" },
        { mimeType: "image/png", data: "aGVsbG8=" },
      ],
    }),
  ]);
  assert.deepEqual(items[0].images, [{ mimeType: "image/png", data: "aGVsbG8=" }]);
});

test("plan entries keep completed, in-progress and pending status", () => {
  const entries = [
    { content: "first", status: "completed", priority: "high" },
    { content: "second", status: "in_progress", priority: "medium" },
    { content: "third", status: "pending" },
  ];
  const t = reduceEvents([ev(1, "plan", { entries })]);
  assert.equal(t.items.length, 1);
  const plan = t.items[0];
  assert.equal(plan.kind, "plan");
  if (plan.kind !== "plan") return;
  const item = plan as PlanItem;
  assert.equal(item.id, "plan:s1:1");
  assert.deepEqual(item.entries, entries);
  assert.deepEqual(
    item.entries.map((e) => e.status),
    ["completed", "in_progress", "pending"],
  );
});

test("turn.steered becomes a steer-role message; a bare steer event is ignored", () => {
  const t = reduceEvents([
    ev(1, "turn.steered", { text: "also do x" }),
    ev(2, "steer", { text: "bare steer" }),
  ]);
  assert.equal(t.items.length, 1);
  const item = t.items[0];
  assert.equal(item.kind, "message");
  if (item.kind !== "message") return;
  assert.equal(item.role, "steer");
  assert.equal(item.text, "also do x");
  assert.equal(item.id, "u:1");
  assert.equal(item.messageId, "");
});

test("skill discovery warnings hide only broken-link noise and keep real loading errors", () => {
  const broken = ev(1, "message.delta", {
    messageId: "w1",
    role: "agent",
    text: 'skill discovery warning: candidate "/home/tester/.agents/skills/omarchy" was skipped because its linked skill directory could not be resolved to an authorized readable directory; see "/tmp/fx.log" for details',
  });
  assert.equal(messages([broken]).length, 0, "legacy broken-link diagnostic wall stays hidden");

  const real = ev(2, "message.delta", {
    messageId: "w2",
    role: "agent",
    text: 'skill discovery warning: candidate "/home/tester/.agents/skills/real-skill" was skipped because SKILL.md could not be read; see "/tmp/fx.log" for details',
  });
  const kept = messages([real]);
  assert.equal(kept.length, 1, "a real skill loading error is not hidden");
  assert.match(kept[0].text, /SKILL\.md could not be read/);

  const t = reduceEvents([ev(3, "notice", { text: "Broken skill link: /home/tester/.agents/skills/omarchy. Repair or remove the link, then reload skills.", tone: "warn" })]);
  const notices = t.items.filter((it) => it.kind === "notice");
  assert.equal(notices.length, 1);
  assert.match(String((notices[0] as { text?: string }).text), /Broken skill link: \/home\/tester\/\.agents\/skills\/omarchy/);
});

test("unknown event types are ignored without throwing", () => {
  let t: ReturnType<typeof reduceEvents> | undefined;
  assert.doesNotThrow(() => {
    t = reduceEvents([
      ev(1, "totally.unknown", { x: 1 }),
      ev(2, "message.delta", { role: "user", messageId: "m1", text: "user deltas are dropped" }),
      ev(3, "", {}),
    ]);
  });
  assert.ok(t);
  assert.deepEqual(t.items, []);
  assert.deepEqual(t.permissions, []);
  assert.deepEqual(t.tools, {});
  assert.equal(t.running, false);
  assert.equal(t.seq, 3, "seq still advances past ignored events");
});

test("tool call and tool update merge by toolCallId into one tool item", () => {
  const pending: ToolState = {
    toolCallId: "t1",
    name: "read_file",
    kind: "read",
    status: "pending",
    rawInput: { path: "a.txt" },
  };
  const completed: ToolState = {
    toolCallId: "t1",
    name: "read_file",
    kind: "read",
    status: "completed",
    rawInput: { path: "a.txt" },
    rawOutput: "contents",
    content: [{ type: "text", text: "contents" }],
  };
  const other: ToolState = { toolCallId: "t2", name: "read_file", kind: "read", status: "pending" };
  const t = reduceEvents([
    ev(1, "tool.call", { tool: pending }),
    ev(2, "tool.update", { tool: completed }),
    ev(3, "tool.call", { tool: other }),
  ]);
  assert.deepEqual(t.tools["t1"], completed, "the latest tool state replaces the earlier one");
  assert.equal(t.tools["t1"].status, "completed");
  assert.equal(t.tools["t1"].rawOutput, "contents");
  assert.deepEqual(t.toolOrder, ["t1", "t2"]);
  assert.deepEqual(
    t.items.map((it) => it.kind),
    ["tool", "tool"],
  );
  assert.deepEqual(
    t.items.map((it) => it.id),
    ["t:t1", "t:t2"],
  );
});
