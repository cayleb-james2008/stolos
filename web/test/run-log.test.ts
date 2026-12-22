import { test } from "node:test";
import assert from "node:assert/strict";
import { withLive } from "../src/lib/run-log.ts";
import { reduceEvents } from "../src/lib/run-state.ts";
import type { FleetEvent } from "../src/lib/types.ts";

const say = (seq: number, text: string): FleetEvent => ({ seq, at: seq, type: "message.delta", data: { role: "agent", messageId: "m1", text } });

test("a run opened while the agent is speaking shows every word once", () => {
  const started: FleetEvent = { seq: 1, at: 1, type: "turn.started", data: { turnId: "t1" } };
  // The page has pieces 2 to 5 as one event; 4 to 6 also came in live while it loaded.
  const all = withLive([started, say(5, "The date bug is fixed")], [say(4, " bug is"), say(5, " fixed"), say(6, ".")]);
  const item = reduceEvents(all).items.at(-1)!;
  assert.equal(item.kind === "agent" && item.text, "The date bug is fixed.");
});
