// What the chat says once, and what stands with a helper.
import { test } from "node:test";
import assert from "node:assert/strict";
import { reduceEvents } from "../src/lib/run-state.ts";
import type { FleetEvent } from "../src/lib/types.ts";

let seq = 0;
const ev = (type: string, data: object = {}): FleetEvent => ({ seq: ++seq, at: 1000 + seq * 100, type, data });
const result = (turnId: string, shared: string[]) => ev("result", { turnId, word: "STOPPED", line: "x", source: "rattle", undo: { ready: false }, shared });

test("a result does not repeat who else works in the folder, and names one that is new", () => {
  const s = reduceEvents([
    ev("notice", { text: "\"Footer\" works in this folder too.", tone: "info", beside: ["Footer"] }),
    result("t1", ["Footer"]),
    result("t2", ["Footer"]),
    result("t3", ["Footer", "Totals"]),
    // The same result sent again, as after "Check now", keeps what it showed.
    result("t3", ["Footer", "Totals"]),
  ]);
  assert.deepEqual(["t1", "t2", "t3"].map((id) => Boolean(s.results[id]!.sharedSaid)), [true, true, false]);
});

test("words to a helper stand with it, and go again when he takes them back", () => {
  const start = [ev("turn.started", { turnId: "t1" }), ev("helper", { id: "helper_prices", name: "prices", role: "builder", task: "Check", state: "done", steps: 0 })];
  const s = reduceEvents([...start, ev("user.message", { text: "to Prices: also check the cart" }), ev("turn.steered", { text: "to prices: and the footer", id: "a1" }), ev("user.message", { text: "to the shop: tomorrow" })]);
  assert.deepEqual(s.helpers.helper_prices!.said!.map((x) => x.text), ["also check the cart", "and the footer"]);
  const back = reduceEvents([...start, ev("turn.steered", { text: "to prices: and the footer", id: "a2" }), ev("turn.withdrawn", { id: "a2" })]);
  assert.deepEqual(back.helpers.helper_prices!.said, []);
});

test("a helper's name may hold a colon: all of it or the first word finds it, and the newest of two", () => {
  const helper = (id: string, name: string) => ev("helper", { id, name, role: "builder", task: "Check", state: "done", steps: 0 });
  const start = [ev("turn.started", { turnId: "t1" }), helper("a", "Prices: cheapest egg"), helper("b", "Prices: dearest egg"), helper("c", "links")];
  const said = (text: string) => Object.values(reduceEvents([...start, ev("user.message", { text })]).helpers).flatMap((h) => (h.said ?? []).map((x) => [h.id, x.text]));
  assert.deepEqual(said("to Prices: cheapest egg: and the cart: both"), [["a", "and the cart: both"]]);
  assert.deepEqual(said("To prices: and the cart"), [["b", "and the cart"]]);
  assert.deepEqual(said("to links: see https://x.test"), [["c", "see https://x.test"]]);
  assert.deepEqual([said("to the shop: we go"), said("to links:"), said("tomorrow: links")], [[], [], []]);
});
