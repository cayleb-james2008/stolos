import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Engine } from "../src/engine.ts";
import { Store } from "../src/store.ts";
import { compactEvents } from "../src/store-events.ts";
import type { FleetEvent } from "../src/types.ts";
import { reduceEvents } from "../../web/src/lib/reduce.ts";
import { runTurnWithApprovals, setupContractEngine } from "./contract-harness.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

test("a contract turn carries resolvable evidence IDs on receipt, proof and contract verdict", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "Create ready.txt.");
    const gate = result.gate;
    assert.equal(gate.verdict, "VERIFIED");
    const ids = gate.evidenceEventIds || [];
    assert.ok(ids.length >= 4, "proof carries evidence IDs");
    assert.deepEqual(gate.done_contract?.evidenceEventIds, ids, "contract verdict carries the same evidence IDs");
    const events = h.store.readCompactedEvents(session.id);
    const bySeq = new Map(events.map((e) => [e.seq, e]));
    for (const seq of ids) {
      const ev = bySeq.get(seq);
      assert.ok(ev, "evidence ID " + seq + " resolves to a replay event");
      assert.equal(ev.sessionId, session.id, "resolved in the same session");
      assert.match(gate.receiptText, new RegExp("^evidence_event " + seq + " " + session.id + " " + result.turnId + " ", "m"));
    }
    const edit = gate.edits.find((e) => e.eventSeq !== undefined);
    const check = gate.checks.find((c) => c.eventSeq !== undefined);
    const crit = gate.done_contract?.criteria[0];
    assert.ok(edit?.eventSeq && edit.approvalEventSeq, "edit links to its tool event and approval event");
    assert.ok(check?.eventSeq, "check links to its tool event");
    assert.ok(crit?.baseline?.eventSeq && crit.result?.eventSeq, "contract baseline and result link to events");
    for (const seq of [edit.eventSeq, edit.approvalEventSeq, check.eventSeq, crit.baseline.eventSeq, crit.result.eventSeq]) {
      assert.ok(seq !== undefined && ids.includes(seq), "per-item seq is in evidenceEventIds");
      assert.ok(bySeq.has(seq), "per-item seq resolves");
    }
    assert.equal(bySeq.get(edit.approvalEventSeq!)?.type, "permission.resolved");
    assert.equal(bySeq.get(check.eventSeq!)?.type, "tool.update");
    assert.equal(bySeq.get(crit.baseline.eventSeq!)?.type, "done_contract");
    for (const line of gate.receiptText.split("\n").filter((l) => l.startsWith("evidence_"))) {
      assert.doesNotMatch(line, /ready\.txt|check ok|write_file/, "receipt evidence lines store IDs only");
    }
  } finally {
    h.cleanup();
  }
});

test("evidence seqs stay stable across restart and compaction and new events keep seq monotonic", async () => {
  const h = setupContractEngine();
  let reopened: Engine | null = null;
  try {
    const { session } = await h.engine.createSession(h.project.id);
    const result = await runTurnWithApprovals(h, session.id, "Create ready.txt.");
    const ids = result.gate.evidenceEventIds || [];
    const before = new Map(h.store.readCompactedEvents(session.id).map((e) => [e.seq, e]));
    assert.ok(ids.length > 0);
    for (const id of ids) assert.ok(before.has(id));
    h.engine.dispose();

    const store2 = new Store(path.join(h.dir, "data"));
    store2.load();
    reopened = new Engine({ store: store2, fxPath: FAKE_FX });
    const events2: FleetEvent[] = [];
    reopened.subscribe((e) => events2.push(e));
    const afterRestart = new Map(store2.readCompactedEvents(session.id).map((e) => [e.seq, e]));
    for (const id of ids) {
      const old = before.get(id)!;
      const now = afterRestart.get(id);
      assert.ok(now, "seq " + id + " still resolves after restart");
      assert.equal(now.type, old.type);
      assert.equal(now.at, old.at);
      assert.equal(now.sessionId, old.sessionId);
    }
    store2.compactSessionLog(session.id, { force: true });
    const afterCompact = new Map(store2.readCompactedEvents(session.id).map((e) => [e.seq, e]));
    for (const id of ids) assert.ok(afterCompact.has(id), "compaction keeps seq " + id);

    const h2 = { ...h, store: store2, engine: reopened, events: events2 };
    const maxBefore = Math.max(...[...afterRestart.keys()]);
    const next = await runTurnWithApprovals(h2, session.id, "/noop-write");
    assert.ok(next.turnEvents.some((e) => e.seq > maxBefore), "new turn events use higher seq after restart");
    const afterNext = new Map(store2.readCompactedEvents(session.id).map((e) => [e.seq, e]));
    for (const id of ids) assert.equal(afterNext.get(id)?.type, before.get(id)?.type, "old evidence ID remains stable");
  } finally {
    reopened?.dispose();
    h.cleanup();
  }
});

test("compaction keeps the completion tool.update seq and non-delta evidence events", () => {
  const base = { at: 10, sessionId: "s1" };
  const events: FleetEvent[] = [
    { ...base, seq: 1, type: "tool.call", data: { tool: { toolCallId: "t1", status: "pending" } } },
    { ...base, seq: 2, type: "tool.update", data: { tool: { toolCallId: "t1", status: "in_progress" } } },
    { ...base, seq: 3, type: "tool.update", data: { tool: { toolCallId: "t1", status: "completed" } } },
    { ...base, seq: 4, type: "permission.resolved", data: { requestId: "p1" } },
    { ...base, seq: 5, type: "done_contract", data: { turnId: "T1" } },
  ];
  const compacted = compactEvents(events);
  assert.deepEqual(compacted.map((e) => e.seq), [1, 3, 4, 5]);
  assert.equal((compacted[1].data.tool as { status?: string }).status, "completed");
});

test("an auto-mode fs write without a tool card still gets a resolvable replay evidence event", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    await h.engine.setConfig(session.id, "mode", "auto");
    const { turnId } = await h.engine.prompt(session.id, "/fs-auto-twice");
    const deadline = Date.now() + 8000;
    let gate: import("../src/types.ts").GateResult | null = null;
    while (Date.now() < deadline && !gate) {
      const ev = h.events.find((e) => e.type === "gate" && e.data.turnId === turnId);
      if (ev) gate = ev.data.result as import("../src/types.ts").GateResult;
      else await new Promise((r) => setTimeout(r, 10));
    }
    assert.ok(gate, "gate emitted");
    assert.equal(gate.verdict, "NEEDS_CHECK");
    assert.equal(gate.edits.length, 2);
    const seqs = gate.edits.map((e) => e.eventSeq);
    assert.ok(seqs.every((seq) => typeof seq === "number"), "every auto-fs edit links to a real event");
    const ids = gate.evidenceEventIds || [];
    const events = new Map(h.store.readCompactedEvents(session.id).map((e) => [e.seq, e]));
    for (const seq of seqs) {
      assert.ok(seq !== undefined && ids.includes(seq), "edit seq is in proof evidence IDs");
      assert.ok(events.has(seq), "edit seq resolves in the compacted replay");
    }
    assert.match(gate.receiptText, /^evidence_ref edit 0 /m);
    assert.match(gate.receiptText, /^evidence_ref edit 1 /m);
  } finally {
    h.cleanup();
  }
});

test("an old proof record without evidence IDs still reduces with no link data", () => {
  const gate = { verdict: "VERIFIED", source: "ts", summary: "old proof", checks: [], edits: [], receiptText: "fleet-gate-receipt v1", at: 5 };
  const t = reduceEvents([{ seq: 1, at: 5, sessionId: "s1", type: "gate", data: { turnId: "T1", result: gate } }]);
  assert.equal(t.gate?.evidenceEventIds, undefined);
  assert.equal(t.gate?.done_contract, undefined);
});
