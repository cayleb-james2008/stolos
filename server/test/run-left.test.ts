// A run of Stolos's own that was stopped or whose check fails is not called done, until that is mended.
import test from "node:test";
import assert from "node:assert/strict";
import { leftOf } from "../src/run/left.ts";
import { bad, fixture, good, goodEdit, skip } from "./run-harness.ts";

test("how a turn ended, in the words that chats of OpenCode use", () => {
  type Turn = [turnId: string, word: string, more?: { undo?: object; check?: string }];
  const log = (...turns: Turn[]) => turns.flatMap(([turnId, word, { undo, check } = {}], i) => [
    ...(check ? [{ seq: 2 * i, at: 2 * i, sessionId: "s", type: "check", data: { turnId, command: check, when: "after", state: "x" } }] : []),
    { seq: 2 * i + 1, at: 2 * i + 1, sessionId: "s", type: "result", data: { turnId, word, undo } },
  ]);
  const left = (...turns: Turn[]) => leftOf(log(...turns), "end_turn");
  assert.deepEqual(["VERIFIED", "ANSWERED", "UNCHECKED", "FAILED", "CHECK_FAILED"].map((word) => left(["a", word])), [undefined, undefined, undefined, "a check fails", "a check fails"]);
  assert.equal(left(["a", "FAILED"], ["b", "ANSWERED"]), "a check fails", "the next request did not mend it");
  assert.equal(left(["a", "FAILED"], ["b", "VERIFIED"]), undefined);
  assert.equal(left(["a", "FAILED", { check: "npm test" }], ["b", "VERIFIED", { check: "npm run lint" }]), "a check fails", "nor did another check that passed");
  assert.equal(left(["a", "FAILED", { check: "npm test" }], ["b", "VERIFIED", { check: "npm run test" }]), undefined);
  assert.equal(left(["a", "FAILED"], ["a", "FAILED", { undo: { ready: false, done: {} } }]), undefined, "what failed is undone");
  assert.deepEqual(["cancelled", "error", "connection_lost"].map((why) => leftOf([], why)), ["stopped", "stopped with an error", "stopped with an error"]);
});
test("a check that fails and a Stop stay with the run, and go with the next work or a check that passes", { skip }, async (t) => {
  const f = await fixture(t);
  const left = () => f.store.getSession(f.id)!.left;
  await f.go({ do: [{ write: ["value.js", bad] }] });
  assert.equal(left(), "a check fails");
  f.put("value.js", good);
  await f.runs.check(f.id);
  assert.equal(left(), undefined);
  await f.runs.prompt(f.id, f.script({ do: [goodEdit, { sh: "sleep 100" }] }));
  await f.until(() => f.of("tool.call").length > 2, "work");
  const ended = f.of("turn.ended").length;
  f.runs.cancel(f.id);
  await f.until(() => f.of("turn.ended").length > ended, "the end");
  await f.until(() => left() === "stopped", "stopped");
  await f.go("hello");
  assert.equal(left(), undefined);
  const { turnId } = await f.go({ do: [{ write: ["value.js", bad] }] });
  await f.go("hello");
  assert.equal(left(), "a check fails", "still");
  await f.runs.undo(f.id, turnId);
  assert.equal(left(), undefined, "what failed is undone");
});
