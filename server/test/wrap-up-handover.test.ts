// Compaction-proof structured handover and "wrap up" / "finish up" pinning and ledger tests.
import test from "node:test";
import assert from "node:assert/strict";
import { continuitySummary, handover } from "../src/run/handover.ts";
import { buildWrapUpLedger, executeWrapUp, hasWrapUpInLog, isWrapUpIntent, WRAP_UP_PIN } from "../src/run/wrap-up.ts";
import type { FleetEvent } from "../src/types.ts";

test("isWrapUpIntent and hasWrapUpInLog recognize wrap up / finish up without false positives", () => {
  assert.equal(isWrapUpIntent("okay please wrap up now"), true);
  assert.equal(isWrapUpIntent("Let's finish up and report what passed"), true);
  assert.equal(isWrapUpIntent("Wrap it up, ship what works"), true);
  assert.equal(isWrapUpIntent("Build the wrapper component"), false);
  assert.equal(isWrapUpIntent("Check if finish line renders"), false);

  const log: FleetEvent[] = [
    { seq: 1, at: 1, sessionId: "s", type: "user.message", data: { text: "Build feature X" } },
    { seq: 2, at: 2, sessionId: "s", type: "turn.steered", data: { text: "Actually finish up now" } },
  ];
  assert.equal(hasWrapUpInLog(log), true);
});

test("handover preserves Goal, Decisions, Modified Files, Open Checks and pins wrap-up across compaction", () => {
  let seq = 0;
  const ev = (type: string, data: Record<string, unknown>): FleetEvent => ({ seq: ++seq, at: seq * 100, sessionId: "s1", type, data });
  const events: FleetEvent[] = [
    ev("user.message", { text: "First old request that should get cut by length" }),
    ev("message.delta", { role: "agent", messageId: "m0", text: "a".repeat(8000) }),
    ev("noted", { text: "Keep every file at or under 300 lines." }),
    ev("check", { id: "c1", command: "npm test", state: "failed" }),
    ev("changes", { turnId: "t1", from: "a", to: "b", files: [{ path: "server/src/run/worktrees.ts" }] }),
    ...Array.from({ length: 12 }, (_, i) => [
      ev("user.message", { text: `Implement swarm worktree part ${i} carefully` }),
      ev("message.delta", { role: "agent", messageId: `m${i + 1}`, text: "z".repeat(2600) }),
    ]).flat(),
    ev("user.message", { text: "Please wrap up now" }),
  ];

  const summary = continuitySummary(events);
  assert.equal(summary.wrappedUp, true);
  assert.ok(summary.decisions.includes("Keep every file at or under 300 lines."));
  assert.ok(summary.modifiedFiles.includes("server/src/run/worktrees.ts"));
  assert.ok(summary.openChecks.some((c) => c.includes("npm test (failed)")));

  const text = handover(events)!;
  assert.match(text, /\[Continuity\]/);
  assert.ok(text.includes(WRAP_UP_PIN), "wrap-up pin survives heavy compaction");
  assert.match(text, /Keep every file at or under 300 lines\./);
  assert.match(text, /Open checks: npm test \(failed\)/);
  assert.match(text, /earlier requests are left out/);
});

test("the wrap-up ledger names what passed and what did not", () => {
  const emitted: Array<{ type: string; data: Record<string, unknown> }> = [];
  const file = { path: "index.ts", status: "changed" as const, added: 1, removed: 1, binary: false, size: 20 };
  const ok = executeWrapUp({ files: [file], checks: [{ command: "npm test", exit: 0 }], emit: (type, data) => emitted.push({ type, data }) });
  assert.deepEqual(ok.unproven, []);
  assert.equal(emitted[0]?.type, "wrapup.done");
  const bad = executeWrapUp({ files: [file], checks: [{ command: "npm test", exit: 1 }] });
  assert.ok(bad.unproven.some((u) => u.includes("check failed")));
  assert.ok(buildWrapUpLedger({ files: [], checks: [] }).summary.includes("nothing verified yet"));
});
