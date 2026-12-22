// His OpenCode commands: listed beside the skills, and sent as their file's text with his words.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandCommand, listCommands } from "../src/commands.ts";
import { fixture, skip } from "./run-harness.ts";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-commands-")));
const dir = path.join(root, "commands");
const before = process.env.FLEET_IDE_COMMANDS;
const put = (name: string, text: string) => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
};
const none = () => false;

beforeEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  process.env.FLEET_IDE_COMMANDS = dir;
});
after(() => {
  if (before === undefined) delete process.env.FLEET_IDE_COMMANDS;
  else process.env.FLEET_IDE_COMMANDS = before;
  fs.rmSync(root, { recursive: true, force: true });
});

test("his commands are listed with their description; other files are ignored", () => {
  put("sharpen.md", "---\ndescription: Rewrite a rough prompt.\nagent: x\n---\n\nRewrite: $ARGUMENTS\n");
  put("next.md", "---\ndescription: >\n  Suggest three\n  next prompts.\n---\n\nRead the chat.\n");
  put("notes.txt", "not a command\n");
  fs.mkdirSync(path.join(dir, "sub"), { recursive: true });
  assert.deepEqual(listCommands().map((c) => [c.name, c.description]), [
    ["next", "Suggest three next prompts."],
    ["sharpen", "Rewrite a rough prompt."],
  ]);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.deepEqual(listCommands(), []);
});

test("$ARGUMENTS becomes his words; no placeholder appends them after a blank line", () => {
  put("sharpen.md", "Rewrite this prompt: $ARGUMENTS");
  put("next.md", "Read the last 6 messages.\n\n$ARGUMENTS");
  put("plain.md", "Explain this code clearly.");
  assert.equal(expandCommand("/sharpen make it shorter", none), "Rewrite this prompt: make it shorter");
  assert.equal(expandCommand("/next", none), "Read the last 6 messages.");
  assert.equal(expandCommand("/next and more", none), "Read the last 6 messages.\n\nand more");
  assert.equal(expandCommand("/plain src/cache.ts", none), "Explain this code clearly.\n\nsrc/cache.ts");
  assert.equal(expandCommand("/plain", none), "Explain this code clearly.");
  // His words are literal, even with $ patterns.
  assert.equal(expandCommand("/sharpen keep $& and $$", none), "Rewrite this prompt: keep $& and $$");
  // Not at the start, or not a command he has: unchanged.
  assert.equal(expandCommand("use /sharpen here", none), "use /sharpen here");
  assert.equal(expandCommand("/unknown words", none), "/unknown words");
  // A skill with the same name wins.
  assert.equal(expandCommand("/sharpen make it shorter", (name) => name === "sharpen"), "/sharpen make it shorter");
});

test("a sent command reaches the engine as its text; the chat shows what he typed; a skill wins over a command", { skip }, async (t) => {
  put("cmd-next.md", "---\ndescription: Next steps.\n---\n\nSuggest three next prompts about $ARGUMENTS.\n");
  put("cmd-plain.md", "---\ndescription: Plain.\n---\n\nRewrite the prompt.");
  put("cmd-tidy.md", "---\ndescription: Tidy command.\n---\n\nCommand body for $ARGUMENTS.\n");
  t.after(() => {
    if (before === undefined) delete process.env.FLEET_IDE_COMMANDS;
    else process.env.FLEET_IDE_COMMANDS = before;
  });
  process.env.FLEET_IDE_COMMANDS = dir;
  const f = await fixture(t);
  fs.mkdirSync(path.join(f.project, ".agents/skills/cmd-tidy"), { recursive: true });
  fs.writeFileSync(path.join(f.project, ".agents/skills/cmd-tidy/SKILL.md"), "---\nname: cmd-tidy\ndescription: d\n---\n");

  await f.go("/cmd-next the cache");
  assert.equal(f.notes("prompt")[0].text, "Suggest three next prompts about the cache.");
  assert.equal(f.of("user.message")[0].text, "/cmd-next the cache");

  await f.go("/cmd-plain make it shorter");
  assert.equal(f.notes("prompt")[1].text, "Rewrite the prompt.\n\nmake it shorter");

  await f.go("/cmd-tidy the cache");
  assert.equal(f.notes("prompt")[2].text, "$cmd-tidy the cache");
});
