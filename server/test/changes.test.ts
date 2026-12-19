import test from "node:test";
import assert from "node:assert/strict";
import { reduceEvents } from "../../web/src/lib/reduce.ts";
import { changesSummary, collectRunChanges } from "../../web/src/lib/changes.ts";
import type { DiffPreview, FleetEvent, GateResult, ToolState } from "../../web/src/lib/types.ts";

const diff = (path: string, additions: number, deletions: number, extra: Partial<DiffPreview> = {}): DiffPreview => ({
  path,
  additions,
  deletions,
  lines: [{ t: "hunk", text: "+x" }],
  truncated: false,
  created: false,
  changed: additions > 0 || deletions > 0,
  ...extra,
});

const tool = (toolCallId: string, status: string, d?: DiffPreview, kind = "edit"): ToolState => ({
  toolCallId,
  name: "write_file",
  kind,
  status,
  rawInput: { path: d?.path || "x.txt", content: "x" },
  diff: d ?? null,
});

const gate = (edits: Array<{ path: string | null; kind?: string }>): GateResult => ({
  verdict: edits.length ? "NEEDS_CHECK" : "NO_CHANGES",
  source: "ts",
  summary: "summary",
  checks: [],
  edits: edits.map((e, i) => ({ path: e.path, at: i + 1, kind: e.kind || "edit" })),
  receiptText: "fleet-gate-receipt v1",
  at: 100,
});

const ev = (seq: number, type: string, data: Record<string, unknown>): FleetEvent => ({ seq, at: seq, sessionId: "s", type, data });

test("collectRunChanges groups completed diffs, skips pending/no-op edits and counts receipt paths", () => {
  const events: FleetEvent[] = [
    ev(1, "tool.call", { tool: tool("t1", "in_progress", diff("hello.txt", 1, 0)) }),
    ev(2, "tool.update", { tool: tool("t1", "completed", diff("hello.txt", 1, 0)) }),
    ev(3, "tool.call", { tool: tool("t2", "pending", diff("pending.txt", 3, 0)) }),
    ev(4, "tool.update", { tool: tool("t3", "completed", diff("same.txt", 0, 0, { changed: false })) }),
    ev(5, "tool.update", { tool: tool("t4", "completed", diff("hello.txt", 2, 1)) }),
    ev(6, "tool.update", { tool: tool("t5", "completed", diff("legacy-same.txt", 0, 0, { changed: undefined, created: false })) }),
    ev(7, "gate", {
      result: gate([{ path: "hello.txt" }, { path: "hello.txt" }, { path: "fs.txt" }, { path: null, kind: "shell" }]),
    }),
  ];
  const changes = collectRunChanges(reduceEvents(events));
  const byPath = new Map(changes.map((c) => [c.path, c]));
  assert.equal(byPath.has("pending.txt"), false, "pending edits are not changes yet");
  assert.equal(byPath.has("same.txt"), false, "no-op edit previews are hidden");
  assert.equal(byPath.has("legacy-same.txt"), false, "line-count fallback hides old no-op previews");
  assert.equal(byPath.get("hello.txt")?.edits, 2);
  assert.equal(byPath.get("hello.txt")?.diffs.length, 2);
  assert.equal(byPath.get("fs.txt")?.edits, 1);
  assert.equal(byPath.get("fs.txt")?.diffs.length, 0);
  assert.equal(byPath.get("")?.edits, 1);
  assert.equal(byPath.get("")?.diffs.length, 0);
  assert.equal(changesSummary(changes), "3 changes");
});

test("a running turn shows completed diffs before its gate receipt lands", () => {
  const events: FleetEvent[] = [ev(1, "tool.update", { tool: tool("t1", "completed", diff("live.txt", 2, 0)) })];
  const changes = collectRunChanges(reduceEvents(events));
  assert.equal(changes.length, 1);
  assert.equal(changes[0].path, "live.txt");
  assert.equal(changes[0].edits, 1);
  assert.equal(changesSummary(changes), "1 file changed");
});

test("changesSummary counts shell-only changes and empty runs", () => {
  assert.equal(changesSummary([]), "No changes");
  const events: FleetEvent[] = [ev(1, "gate", { result: gate([{ path: null, kind: "shell" }]) })];
  const changes = collectRunChanges(reduceEvents(events));
  assert.equal(changes.length, 1);
  assert.equal(changesSummary(changes), "1 change");
});
