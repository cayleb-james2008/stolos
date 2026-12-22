// An order he begins a message with stays in force on each later message: one line names it and where its text is.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fixture, skip } from "./run-harness.ts";
import { skillAccess } from "../src/run/skills.ts";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-order-")));
const commands = path.join(root, "commands");
const before = process.env.FLEET_IDE_COMMANDS;
const putCommand = (name: string, text: string) => {
  fs.mkdirSync(commands, { recursive: true });
  fs.writeFileSync(path.join(commands, name), text);
};
const putSkill = (project: string, name: string) => {
  fs.mkdirSync(path.join(project, ".agents", "skills", name), { recursive: true });
  fs.writeFileSync(path.join(project, ".agents", "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\n`);
};
const prompts = (f: Awaited<ReturnType<typeof fixture>>) => f.notes("prompt").filter((p) => p.text !== "/compact");
const sent = (f: Awaited<ReturnType<typeof fixture>>, i: number): string[] => prompts(f)[i].blocks;
const orderLines = (f: Awaited<ReturnType<typeof fixture>>, i: number): string[] => sent(f, i).filter((b) => b.includes("still holds"));

beforeEach(() => {
  fs.rmSync(commands, { recursive: true, force: true });
  process.env.FLEET_IDE_COMMANDS = commands;
});
after(() => {
  if (before === undefined) delete process.env.FLEET_IDE_COMMANDS;
  else process.env.FLEET_IDE_COMMANDS = before;
  fs.rmSync(root, { recursive: true, force: true });
});

test("an order holds over three messages and after a summary; normal mode ends it", { skip }, async (t) => {
  const f = await fixture(t);
  putSkill(f.project, "iter");
  const skillFile = path.join(f.project, ".agents", "skills", "iter", "SKILL.md");

  await f.go("/iter make the page");
  assert.deepEqual(orderLines(f, 0), [], "the message that begins the order carries its text, not the line");

  await f.go("what changed?");
  const line = orderLines(f, 1);
  assert.equal(line.length, 1, "one line on the later message");
  assert.ok(!line[0]!.includes("\n"), "it is one line");
  assert.match(line[0]!, /order \/iter still holds/);
  assert.ok(line[0]!.includes(skillFile), "it says where the skill text is");

  await f.runs.compact(f.id);
  await f.go("which order holds?");
  assert.deepEqual(orderLines(f, 2), line, "a summary does not end the order");

  await f.go("normal mode");
  assert.deepEqual(orderLines(f, 3), [], "normal mode ends it");
  await f.go("anything else");
  assert.deepEqual(orderLines(f, 4), [], "and it stays ended");
});

test("another order replaces the first; stop NAME ends it", { skip }, async (t) => {
  const f = await fixture(t);
  putSkill(f.project, "iter");
  putCommand("cmd-next.md", "---\ndescription: Next steps.\n---\n\nSuggest steps about $ARGUMENTS.\n");
  const commandFile = path.join(commands, "cmd-next.md");

  await f.go("/iter make the page");
  await f.go("what changed?");
  assert.match(orderLines(f, 1)[0]!, /order \/iter still holds/);

  await f.go("/cmd-next the cache");
  assert.deepEqual(orderLines(f, 2), [], "the replacing order's own message carries its text, not the line");
  assert.ok(sent(f, 2).some((b) => b.startsWith("Suggest steps about the cache.")));

  await f.go("go on");
  const line = orderLines(f, 3);
  assert.equal(line.length, 1);
  assert.match(line[0]!, /order \/cmd-next still holds/);
  assert.ok(line[0]!.includes(commandFile), "it says where the command text is");
  assert.doesNotMatch(line[0]!, /\/iter/);

  await f.go("stop cmd-next");
  assert.deepEqual(orderLines(f, 4), [], "stop NAME ends the order it names");
  await f.go("again");
  assert.deepEqual(orderLines(f, 5), [], "and it stays ended");

  // Words that are not a skill or a command start no order.
  await f.go("/nothing here");
  await f.go("still nothing");
  assert.deepEqual(orderLines(f, 7), []);
});

test("a skill with punctuation after its name starts an order; his commands are shown in the box", { skip }, async (t) => {
  const f = await fixture(t);
  putSkill(f.project, "iter");
  putCommand("cmd-next.md", "---\ndescription: Next steps.\n---\n\nSuggest steps.\n");
  await f.go("/iter, make the page");
  await f.go("what now?");
  assert.equal(orderLines(f, 1).length, 1);
  assert.match(orderLines(f, 1)[0]!, /order \/iter still holds/);
  assert.ok(skillAccess(f.project).mounts.some((m) => m.to === commands), "his commands folder is readable in the box");
  fs.writeFileSync(path.join(commands, ".env"), "KEY=1\n");
  assert.ok(!skillAccess(f.project).mounts.some((m) => m.to === commands), "a folder with a key is not shown");
});
