// What was silent or misleading: freeing memory, a message to a helper, a folder that is shared, a run that is done.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip, goodEdit } from "./run-harness.ts";
import { claudeRun } from "./claude-kit.ts";

const notices = (f: { of: (type: string) => any[] }) => f.of("notice").map((n) => n.text);

test("freeing up memory says at once that it began, and then that it is done", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("look around");
  const before = f.of("notice").length;
  const asked = f.runs.compact(f.id);
  await f.until(() => f.of("notice").length > before, "the first line", 2000);
  await asked;
  assert.deepEqual(f.of("notice").slice(before).map((n) => [n.text, n.about, Boolean(n.summed)]), [
    ["Summing up the chat so it can go on.", "memory", false],
    ["Summed up. It goes on from here.", "memory", true],
  ]);
});

test("when it could not, the line that said it began is taken away", { skip }, async (t) => {
  const f = await claudeRun(t);
  await f.go({ do: [{ say: "Done." }] });
  f.put(".fake-fx/no-compact", "");
  await assert.rejects(f.runs.compact(f.id));
  assert.deepEqual(f.of("notice").at(-1), { text: "", about: "memory", tone: "info" });
});

const HELPER = { helper: { name: "prices", profile: "builder", task: "Check the prices page", output: "The prices are right." } };

test("\"to NAME:\" tells the engine whom he means, and the helper gets it and answers", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [HELPER] });
  const { end } = await f.go("to Prices: also check the cart");
  assert.equal(end.stopReason, "end_turn");
  const [, second] = f.notes("prompt");
  const line = second.blocks.filter((b: string) => b.includes("He means the helper"));
  assert.equal(line.length, 1);
  assert.match(line[0], /^\[Stolos, not the user\] He means the helper "prices"/);
  assert.equal(second.text, "to Prices: also check the cart", "his own words are untouched");
  assert.deepEqual(f.of("user.message").at(-1).text, "to Prices: also check the cart", "and the line is not shown to him");
  const last = f.of("helper").filter((h) => h.name === "prices").at(-1);
  assert.deepEqual([last.task, last.state], ["also check the cart", "done"]);
  assert.match(last.report, /also check the cart/);
  assert.match(f.of("message.delta").map((d) => d.text).join(""), /prices says: /);
});

test("added while it works it gets the same line, and words for nobody here get none", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [HELPER, { steered: true }] }));
  await f.until(() => f.of("helper").some((h) => h.state === "done"), "the helper");
  await f.runs.steer(f.id, "to prices: and the cart");
  await f.until(() => f.of("turn.ended").length, "turn end");
  assert.match(f.notes("steer")[0].text, /He means the helper "prices"/);
  assert.equal(f.of("helper").at(-1).task, "and the cart");
  await f.go("to the shop: we go tomorrow");
  assert.equal(f.notes("prompt").at(-1).blocks.some((b: string) => b.includes("He means")), false);
});

test("Claude's helper wakes again in its own row, also when he says only the first word of its name or Claude started anew", { skip }, async (t) => {
  const f = await claudeRun(t);
  const name = "Prices: cheapest egg";
  await f.go({ do: [{ helper: { name, role: "builder", task: "Check the prices page", output: "Right." } }] });
  for (const words of ["also check the cart", "and the footer"]) {
    await f.go("to prices: " + words);
    const rows = f.of("helper");
    assert.deepEqual([...new Set(rows.map((h) => h.name))], [name], "one row");
    assert.deepEqual([rows.at(-1).task, rows.at(-1).state, rows.at(-1).report], [words, "done", "Got it: " + words]);
    assert.match(f.said(), /Prices: cheapest egg says: /);
    await f.rest();
  }
});

test("who else works in the folder is said once, and again only when it is another run", { skip }, async (t) => {
  const f = await fixture(t);
  const hold = f.script({ do: [{ door: ["run_outside", { command: "true", why: "wait here" }] }] });
  const other = async () => (await f.runs.create(f.projectId)).session.id;
  await f.runs.prompt(f.id, hold);
  await f.until(() => f.of("ask")[0], "card");
  const b = await other();
  const said = () => f.events.filter((e) => e.sessionId === b && e.type === "notice").map((e) => String(e.data.text)).filter((text) => text.includes("in this folder too"));
  const turn = async () => {
    const ended = () => f.events.filter((e) => e.sessionId === b && e.type === "turn.ended").length;
    const had = ended();
    await f.runs.prompt(b, f.script({ do: [goodEdit] }));
    await f.until(() => ended() > had, "end of b");
  };
  await turn();
  await turn();
  assert.equal(said().length, 1, said().join("\n"));
  const c = await other();
  await f.runs.rename(c, "The totals");
  await f.runs.prompt(c, hold);
  await f.until(() => f.events.some((e) => e.sessionId === c && e.type === "ask"), "c's card");
  await turn();
  assert.equal(said().length, 2);
  assert.match(said()[1]!, / and /);
});
