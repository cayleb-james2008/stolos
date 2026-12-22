// What he typed, what he is told, and what the agent was given.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip, goodEdit, good, VAULT } from "./run-harness.ts";

test("/name of a skill goes to fx as $name; his words stay as typed", { skip }, async (t) => {
  const f = await fixture(t);
  fs.mkdirSync(path.join(f.project, ".agents/skills/tidy"), { recursive: true });
  fs.writeFileSync(path.join(f.project, ".agents/skills/tidy/SKILL.md"), "---\nname: tidy\ndescription: d\n---\n");
  // fx is told which skills it has when it starts.
  await f.runs.close(f.id);
  await f.go("/tidy this, then /tidy. Not /nothing or a/tidy");
  assert.equal(f.notes("prompt")[0].text, "$tidy this, then $tidy. Not /nothing or a/tidy");
  assert.equal(f.of("user.message")[0].text, "/tidy this, then /tidy. Not /nothing or a/tidy");
});

test("the first turn says what of his memory the agent was given, once", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("hello");
  await f.go("again");
  assert.equal(f.of("memory").length, 1);
  assert.equal(typeof f.of("memory")[0].lessons, "number");
  assert.equal(typeof f.of("memory")[0].skills, "number");
});

test("an agent can leave a line in his project note; he sees it, and three per request is the most", { skip }, async (t) => {
  const note = path.join(VAULT, "projects", "p.md");
  const fleet = path.join(VAULT, "fleet", "scripts");
  fs.mkdirSync(path.dirname(note), { recursive: true });
  fs.mkdirSync(fleet, { recursive: true });
  fs.writeFileSync(note, "# P\n\n## Status\n- old\n");
  fs.writeFileSync(path.join(fleet, "decisions_hook.py"), "import json\nprint(json.dumps({'hookSpecificOutput': {'additionalContext': 'PROJECT NOTE p (" + note + "):\\n# P'}}))\n");
  const none = process.env.FLEET_IDE_FLEET_REPO;
  process.env.FLEET_IDE_FLEET_REPO = path.dirname(fleet);
  t.after(() => (process.env.FLEET_IDE_FLEET_REPO = none));
  const f = await fixture(t);
  await f.go({ do: ["He wants hats.", "Coats are left.", "A trap.", "One too many."].map((text) => ({ door: ["note", { text }] })) });
  assert.deepEqual(f.of("noted"), [{ text: "He wants hats.", where: "p.md" }, { text: "Coats are left.", where: "p.md" }, { text: "A trap.", where: "p.md" }]);
  assert.match(f.notes("door")[3].answer, /^Not saved: 3 lines/);
  assert.match(fs.readFileSync(note, "utf8"), /A trap\.\n.*Coats are left\.\n.*He wants hats\.\n- old\n$/);
  assert.ok(f.of("memory")[0].notes.some((line: string) => line.startsWith("Project note, ")));
});

test("a service's no is one sentence on the result, marked as a limit", { skip }, async (t) => {
  const f = await fixture(t);
  const why = "OpenCode Go: the free usage limit is used up. It resets at 21:06 on Monday 21 December.";
  const { result, end } = await f.go({ do: [{ refusal: "API request failed · HTTP 402 · FreeUsageLimitError: " + why }] });
  assert.equal(result.word, "STOPPED");
  assert.equal(result.line, why);
  assert.equal(result.limit, true);
  assert.equal(end.stopReason, "refusal");
  assert.deepEqual(f.of("message.delta"), []);
});

test("an error that ends a turn is on the result as its reason", { skip }, async (t) => {
  const f = await fixture(t);
  const { result, end } = await f.go({ do: [{ fail: "Session could not be saved: the disk is read-only" }] });
  assert.equal(result.word, "STOPPED");
  assert.match(result.reason, /Session could not be saved: the disk is read-only/);
  assert.equal(end.stopReason, "error");
  const gone = await f.go({ do: [goodEdit, { exit: true }] });
  assert.match(gone.result.reason, /stopped unexpectedly/);
});

test("Ask first: his own words say no and reach the agent", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.setConfig(f.id, "mode", "ask");
  await f.runs.prompt(f.id, f.script({ do: [goodEdit, { steered: true }] }));
  const ask = await f.until(() => f.of("ask")[0], "card");
  assert.equal(ask.freeText, true);
  f.runs.answer(f.id, ask.id, "reply", "Not like that.");
  await f.until(() => f.of("turn.ended")[0], "turn end");
  assert.equal(f.read("value.js"), good);
  assert.equal(f.of("turn.steered")[0].text, "Not like that.");
  assert.equal(f.notes("steer")[0].text, "Not like that.");
});

test("a key or plan that is refused reads the same way, without the limit mark", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [{ refusal: "API access denied · HTTP 403 · AuthError: That key has no active plan." }] });
  assert.equal(result.line, "That key has no active plan.");
  assert.equal(result.limit, undefined);
  const refused = await f.go({ do: [{ refusal: "configured provider authentication failed · HTTP 401" }] });
  assert.equal(refused.result.reason, "This model service did not accept the key. Look at it in Settings.");
  assert.deepEqual(f.of("message.delta"), []);
});
