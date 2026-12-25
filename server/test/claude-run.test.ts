// A run on his Claude plan does everything a run on fx does, and Claude Code gets no more than it needs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { claudeRun } from "./claude-kit.ts";
import { skip, bad, goodEdit } from "./run-harness.ts";

const FAKE_TOOLS = path.join(import.meta.dirname, "fixtures", "fake-tools.mjs");

/** His OpenCode has one tool server, the fake one, for the length of a test. */
function withServer(t: { after: (fn: () => unknown) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-"));
  const old = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = dir;
  fs.mkdirSync(path.join(dir, "opencode"), { recursive: true });
  fs.writeFileSync(path.join(dir, "opencode", "opencode.json"), JSON.stringify({ mcp: { blender: { type: "local", command: [process.execPath, FAKE_TOOLS], environment: {} } } }));
  t.after(() => {
    if (old === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = old;
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

test("a turn ends with a true result, and its cards read like those of fx", { skip }, async (t) => {
  const f = await claudeRun(t);
  const { result, end } = await f.go({ do: [{ think: "I look first." }, goodEdit, { sh: "node --test" }, { say: "Done, and it works." }] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.equal(end.stopReason, "end_turn");
  assert.equal(f.said(), "Done, and it works.");
  assert.match(f.of("thought.delta").map((e) => e.text).join(""), /I look first/);
  const [edit, command] = f.cards();
  assert.deepEqual([edit.name, edit.kind, edit.rawInput.path, edit.diff.path], ["write_file", "edit", "value.js", "value.js"]);
  assert.deepEqual([edit.diff.additions, edit.diff.deletions], [8, 0]);
  assert.deepEqual([command.name, command.rawInput.command, command.rawOutput.exit_code], ["shell", "node --test", 0]);
  assert.deepEqual(f.of("check").map((c) => [c.by, c.state, c.line]), [["agent", "passed", "1 test passed"]]);
  const rec = f.store.getSession(f.id)!;
  assert.equal(rec.savedBy, "claude");
  assert.match(rec.title, /^Title for /);
  assert.equal(f.of("usage").at(-1).size, 400_000);
});

test("a broken change is sent back to Claude and fixed in the same turn", { skip }, async (t) => {
  const f = await claudeRun(t);
  const { result } = await f.go({ do: [{ write: ["value.js", bad] }], then: [[goodEdit]] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.match(f.notes("prompt")[1].text, /^The check failed on your changed files/);
});

test("Claude has the sign-in and may renew it, and nothing else of his folder", { skip }, async (t) => {
  const f = await claudeRun(t);
  const at = (file: string) => path.join(f.login, file);
  await f.go({ do: [{ look: [at(".signed-in"), at("history.jsonl"), at("projects/other/talk.jsonl")] }, { renew: [at(".signed-in"), "sign-in 2"] }] });
  const [mine, ...others] = f.notes("look")[0].seen;
  assert.equal(mine, "sign-in 1");
  assert.doesNotMatch(others.join(" "), /elsewhere|conversation/);
  assert.equal(fs.readFileSync(at(".signed-in"), "utf8"), "sign-in 2");
  assert.deepEqual(fs.readdirSync(f.login).sort(), [".signed-in", "history.jsonl", "projects", "skills"]);
  assert.equal(fs.readFileSync(at("history.jsonl"), "utf8"), "what he said elsewhere");
});

test("a command sees neither the sign-in nor the token of the run", { skip }, async (t) => {
  const f = await claudeRun(t);
  await f.go({ do: [{ sh: `ls -A ${f.login} > seen.txt; ls -A ${f.own} >> seen.txt; cat ${f.login}/.signed-in ${f.own}/run/shell >> seen.txt; compgen -e > names.txt` }] });
  assert.equal(f.read("seen.txt"), "skills\nconfig\n");
  assert.doesNotMatch(f.read("names.txt"), /STOLOS|CLAUDE|ANTHROPIC/);
  assert.match(f.read("names.txt"), /^HOME$/m);
  assert.ok(f.notes("start")[0].vars.includes("STOLOS_RUN_TOKEN"), "Claude itself needs it");
});

test("Claude gets the helpers, the instructions in its own names and the project's rules", { skip }, async (t) => {
  const f = await claudeRun(t);
  f.put("AGENTS.md", "Tabs, never spaces.");
  await f.go({ do: [{ system: "told.txt" }] });
  assert.match(f.read("told.txt"), /mcp__stolos__check/);
  assert.doesNotMatch(f.read("told.txt"), /mcp_stolos_/);
  assert.match(f.read("told.txt"), /Tabs, never spaces\./);
  assert.ok(fs.readdirSync(path.join(f.own, "config", "agents")).includes("scout.md"));
  assert.equal(fs.statSync(f.own).mode & 0o777, 0o700);
  const { argv } = f.notes("start")[0];
  assert.deepEqual([argv[argv.indexOf("--model") + 1], argv[argv.indexOf("--setting-sources") + 1]], ["haiku", "user"]);
});

test("his answer and a check go through Stolos", { skip }, async (t) => {
  const f = await claudeRun(t);
  const done = f.go({ do: [goodEdit, { door: ["check", {}] }, { door: ["ask_him", { question: "Which colour?", choices: [{ title: "Blue" }, { title: "Red" }] }] }] });
  const ask = await f.until(() => f.of("ask")[0], "his question");
  assert.equal(ask.title, "Which colour?");
  f.runs.answer(f.id, ask.id, ask.options[1].id);
  const { result } = await done;
  assert.equal(result.word, "VERIFIED", result.line);
  assert.match(f.notes("door")[0].text, /Passed/);
  assert.match(f.notes("door")[1].text, /Red/);
  assert.equal(f.cards()[1].name, "mcp_stolos_check");
});

test("two helpers of one name keep their own rows, steps and reports", { skip }, async (t) => {
  const f = await claudeRun(t);
  await f.go({ do: [{ helpers: [{ name: "Look", role: "scout", task: "a", sh: "echo a", output: "Found a." }, { name: "Look", role: "scout", task: "b", output: "Found b." }] }] });
  const last = (name: string) => f.of("helper").findLast((h) => h.name === name);
  assert.deepEqual([last("Look").state, last("Look").steps, last("Look").report], ["done", 1, "Found a."]);
  assert.deepEqual([last("Look 2").state, last("Look 2").steps, last("Look 2").report], ["done", 0, "Found b."]);
  assert.equal(f.said(), "", "a helper's words are not the agent's");
});

test("of a very long output the card keeps the end", { skip }, async (t) => {
  const f = await claudeRun(t);
  await f.go({ do: [{ sh: "seq 1 9000; echo the end" }] });
  const text = f.cards()[0].content[0].content.text;
  assert.match(text, /8999\n9000\nthe end$/);
  assert.ok(text.length < 10_000);
});

test("Whole computer: no box, and never the paid API", { skip }, async (t) => {
  const f = await claudeRun(t);
  process.env.ANTHROPIC_API_KEY = "made up";
  t.after(() => delete process.env.ANTHROPIC_API_KEY);
  await f.runs.setConfig(f.id, "mode", "full-access");
  await f.go({ do: [{ sh: `compgen -e > names.txt; echo free > ${f.root}/outside.txt; echo $STOLOS_RUN_ID > id.txt` }] });
  assert.equal(fs.readFileSync(path.join(f.root, "outside.txt"), "utf8"), "free\n");
  assert.equal(f.read("id.txt"), f.id + "\n", "a program it starts can be found by the run's name");
  assert.ok(!f.notes("start")[0].vars.includes("ANTHROPIC_API_KEY"));
  assert.doesNotMatch(f.read("names.txt"), /^(?:STOLOS_RUN_TOKEN|CLAUDE_|ANTHROPIC)/m);
});

test("a Claude run reaches a tool server after he says yes, and is told about it", { skip }, async (t) => {
  withServer(t);
  const f = await claudeRun(t);
  const done = f.go({ do: [{ door: ["move", { name: "chair" }, "blender"] }] });
  const card = await f.until(() => f.of("ask").find((a) => a.kind === "tool"), "the tool card");
  assert.equal(card.title, "Use Blender?");
  assert.match(card.detail, /works on your computer, outside the box/);
  f.runs.answer(f.id, card.id, "run");
  await done;
  assert.equal(f.notes("door")[0].text, 'Moved {"name":"chair"}');

  const { argv, toolSearch } = f.notes("start")[0];
  const config = JSON.parse(argv[argv.indexOf("--mcp-config") + 1]).mcpServers;
  assert.match(config.blender.url, new RegExp("/door/" + f.id + "/blender$"));
  assert.equal(config.stolos.alwaysLoad, true);
  assert.equal(config.blender.alwaysLoad, undefined);
  assert.equal(config.blender.headers.Authorization, "Bearer ${STOLOS_RUN_TOKEN}");
  assert.equal(argv[argv.indexOf("--tools") + 1].split(",").includes("ToolSearch"), true);
  assert.equal(toolSearch, "true");
  const { allow } = JSON.parse(fs.readFileSync(path.join(f.own, "config", "settings.json"), "utf8")).permissions;
  assert.ok(allow.includes("mcp__stolos") && allow.includes("mcp__blender"));
  const told = fs.readFileSync(path.join(f.own, "run", "prompt.md"), "utf8");
  assert.match(told, /Tool servers: blender\./);
  assert.match(told, /work on his computer, not in the box/);
  assert.match(told, /asked the first time you use one/);
});

test("a no keeps the tool server unused in a Claude run", { skip }, async (t) => {
  withServer(t);
  const f = await claudeRun(t);
  const done = f.go({ do: [{ door: ["move", { name: "chair" }, "blender"] }] });
  const card = await f.until(() => f.of("ask").find((a) => a.kind === "tool"), "the tool card");
  f.runs.answer(f.id, card.id, "no");
  await done;
  assert.match(f.notes("door")[0].text, /^The user said no to Blender in this run\./);
});

test("a run that is deleted takes its Claude folder along", { skip }, async (t) => {
  const f = await claudeRun(t);
  await f.go({ do: [{ say: "Hi." }] });
  assert.ok(fs.existsSync(f.own));
  await f.runs.remove(f.id);
  assert.ok(!fs.existsSync(f.own));
  fs.mkdirSync(path.join(f.data, "claude", "ses_gone"), { recursive: true });
  await f.make().runs.recovered;
  assert.deepEqual(fs.readdirSync(path.join(f.data, "claude")), [], "left over from a crash");
});
