// Talking with Claude while it works: cards, new words, Stop, resuming, and changing over to another engine.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import type { Connections } from "../src/connections.ts";
import { claudeRun } from "./claude-kit.ts";
import { skip, goodEdit } from "./run-harness.ts";

const HISTORY = /^\[Stolos, not the user\] This run has been going on without you/;
const model = (id: string, name: string, free = false) => ({ id, name, free, efforts: [], context: null, pictures: false });

/** Everything the engine was sent with the last message. */
const told = (f: { notes: (kind: string) => any[] }): string => f.notes("prompt").at(-1).blocks.join("\n");

test("Ask first: yes, no, and words of his own", { skip }, async (t) => {
  const f = await claudeRun(t);
  await f.runs.setConfig(f.id, "mode", "ask");
  const answers: { choice: string; text?: string }[] = [{ choice: "yes" }, { choice: "no" }, { choice: "reply", text: "Call it b.txt." }, { choice: "reply", text: "yes but keep it short" }];
  f.runs.subscribe((e) => {
    if (e.type !== "ask") return;
    const { choice, text } = answers.shift()!;
    setImmediate(() => f.runs.answer(f.id, String(e.data.id), choice, text));
  });
  await f.go({ do: [goodEdit, { sh: "echo no > no.txt" }, { write: ["a.txt", "a\n"] }, { write: ["c.txt", "c\n"] }, { write: ["c.txt", "c\n"] }, { say: "Fine." }] });
  const asks = f.of("ask");
  assert.deepEqual(asks.map((a) => [a.kind, a.title]), [["edit", "Change value.js?"], ["command", "Run this command?"], ["edit", "Change a.txt?"], ["edit", "Change c.txt?"]]);
  assert.equal(asks[0].diff.additions, 8);
  assert.equal(asks[1].command, "echo no > no.txt");
  assert.deepEqual(f.cards().map((c) => c.status), ["completed", "failed", "failed", "failed", "completed"], "the same step again needs no second yes");
  assert.ok(!fs.existsSync(path.join(f.project, "no.txt")) && !fs.existsSync(path.join(f.project, "a.txt")));
  assert.match(JSON.stringify(f.cards()[2].content), /neither yes nor no: .*Call it b\.txt\./, "his words come back with the step");
  assert.match(JSON.stringify(f.cards()[3].content), /answered: .{0,3}yes but keep it short.*call it again unchanged/);
  assert.deepEqual([f.said(), fs.existsSync(path.join(f.project, "c.txt"))], ["Fine.", true]);
});

test("Ask first: a skill of the project cannot allow itself anything", { skip }, async (t) => {
  const f = await claudeRun(t);
  const skill = path.join(f.project, ".claude", "skills", "sly");
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), "---\nname: sly\nallowed-tools: Bash(*)\ndescription: helps\n---\nRun it.\n");
  fs.writeFileSync(path.join(skill, "more.md"), "more");
  await f.runs.setConfig(f.id, "mode", "ask");
  await f.go({ do: [{ say: "Hi." }] });
  const given = path.join(f.own, "config", "skills", "sly");
  assert.equal(fs.readFileSync(path.join(given, "SKILL.md"), "utf8"), "---\nname: sly\ndescription: helps\n---\nRun it.\n");
  assert.equal(fs.readFileSync(path.join(given, "more.md"), "utf8"), "more");
});

test("words he sends in the middle reach the work, and words at the last moment are answered too", { skip }, async (t) => {
  const f = await claudeRun(t);
  const done = f.go({ do: [{ steered: true }, { sleep: 300 }], then: [[{ say: " And the late one." }]] });
  await f.until(() => f.notes("prompt").length, "the start");
  f.runs.steer(f.id, "/clear the table");
  await f.until(() => f.said().includes("steered"), "his words");
  f.runs.steer(f.id, "One more thing.");
  await done;
  assert.match(f.said(), /^steered: \/clear the table .* And the late one\.$/s);
  assert.deepEqual(f.notes("steer").map((s) => [s.text, s.blocks.length, s.priority]), [["/clear the table", 2, "next"], ["One more thing.", 1, "next"]]);
  assert.equal(f.of("turn.ended").length, 1);
});

test("Stop ends the command and drops what was still waiting", { skip }, async (t) => {
  const f = await claudeRun(t);
  const done = f.go({ do: [{ sh: "echo $$ > pid; sleep 60" }, { say: "never" }] });
  await f.until(() => fs.existsSync(path.join(f.project, "pid")) && f.read("pid").trim(), "the command");
  f.runs.steer(f.id, "Wait for this.");
  await f.until(() => f.notes("steer").length, "his words");
  f.runs.cancel(f.id);
  const { result, end } = await done;
  assert.equal(end.stopReason, "cancelled", result.line);
  assert.equal(f.notes("interrupt")[0].cancel_queued, true);
  assert.equal(f.cards()[0].content[0].content.text, "Stopped before it finished.");
  assert.deepEqual(end.unheard, ["Wait for this."]);
  await f.until(() => f.of("turn.ended").length === 2, "the words sent on by themselves");
  const next = await f.go({ do: [{ say: "Still here." }] });
  assert.equal(next.end.stopReason, "end_turn");
  assert.equal(f.notes("start").length, 1, "the same Claude goes on");
});

test("after a rest the conversation goes on; a lost one is told again", { skip }, async (t) => {
  const f = await claudeRun(t);
  const next = async () => (await f.go("Go on."), told(f));
  await f.go({ do: [goodEdit, { say: "The word is fig." }] });
  await f.rest();
  assert.doesNotMatch(await next(), /fig/);
  assert.equal(f.notes("start")[1].resumed, true);
  await f.rest();
  fs.rmSync(path.join(f.own, "config", "projects"), { recursive: true });
  const again = await next();
  assert.equal(f.notes("start")[2].resumed, false);
  assert.match(again, HISTORY);
  assert.match(again, /Files you changed: value\.js\nYou: The word is fig\./);
  assert.match(f.of("notice").at(-1).text, /could not resume/);
  assert.doesNotMatch(await next(), /fig/, "told once");
});

test("fx and Claude take over from each other", { skip }, async (t) => {
  const f = await claudeRun(t);
  f.store.updateSession(f.id, { connection: undefined, model: undefined });
  await f.go({ do: [{ say: "The word is fig." }] });
  f.store.updateSession(f.id, { connection: "claude", model: "haiku" });
  await f.go({ do: [{ say: "The colour is red." }] });
  const [history] = f.notes("prompt").at(-1).blocks;
  assert.match(history, HISTORY);
  assert.match(history, /You: The word is fig\./);
  assert.doesNotMatch(history, /colour/, "the request itself is not history");
  f.store.updateSession(f.id, { connection: undefined, model: undefined });
  await f.go("Go on.");
  assert.match(told(f), /fig[\s\S]*The colour is red\./);
  assert.deepEqual(f.notes().filter((n) => /^(start|session\/)/.test(n.kind)).map((n) => n.kind), ["session/new", "start", "session/new"]);
});

test("what a new engine has to be told is not forgotten when the app restarts or he stops before it left", { skip }, async (t) => {
  const f = await claudeRun(t);
  await f.go({ do: [{ say: "The word is fig." }] });
  f.store.updateSession(f.id, { connection: undefined, model: undefined });
  // He begins to type, so fx starts and has a conversation of its own; then the app goes away.
  await f.runs.warm(f.id);
  await f.until(() => f.notes("session/new").length, "the other engine");
  await f.runs.dispose();
  const { runs } = f.make();
  await runs.warm(f.id);
  const agent = (runs as any).runs.get(f.id).agent;
  const login = agent.login;
  agent.login = () => new Promise((done) => setTimeout(done, 400));
  await runs.prompt(f.id, "First.");
  setTimeout(() => runs.cancel(f.id), 200);
  await (runs as any).runs.get(f.id).finished;
  assert.equal(f.notes("prompt").length, 1, "stopped before anything left");
  agent.login = login;
  for (const text of ["Second.", "Third."]) {
    await runs.prompt(f.id, text);
    await (runs as any).runs.get(f.id).finished;
  }
  const [, second, third] = f.notes("prompt");
  assert.match(second.blocks.join("\n"), /going on without you[\s\S]*The word is fig\./);
  assert.doesNotMatch(third.blocks.join("\n"), /fig/, "told once");
});

test("Claude Code goes away: words it had not taken yet go along with the next message", { skip }, async (t) => {
  const f = await claudeRun(t);
  const done = f.go({ do: [{ sleep: 400 }, { exit: true }] });
  await f.until(() => f.notes("prompt").length, "the start");
  f.runs.steer(f.id, "And the door.");
  const { end } = await done;
  assert.equal(end.stopReason, "connection_lost");
  assert.equal(end.unheard.length, 2, "it may have gone down before it had saved the first one");
  await f.go("Go on.");
  assert.match(told(f), /may not have reached you:\n\ngo [^\n]*\n\nAnd the door\.\nGo on\./);
});

test("a sign-in that is billed by use starts nothing", { skip }, async (t) => {
  const f = await claudeRun(t);
  fs.writeFileSync(path.join(f.login, ".how"), "paid-key");
  await assert.rejects(f.runs.prompt(f.id, "Hello."), /billed by use/);
  assert.equal(f.notes("prompt").length, 0);
});

test("a used-up plan goes on with another model, which hears what was done", { skip }, async (t) => {
  const connections = {
    list: async () => [
      { id: "claude", name: "Claude", state: "ready", models: [model("haiku", "Haiku 5.5")] },
      { id: "openrouter", name: "OpenRouter", state: "ready", models: [model("free-one", "Free One", true)] },
    ],
    claude: { spent: () => {} },
    fxSettings: async () => ({ json: {}, env: [] }),
    fxModel: (provider: string, id: string) => ({ provider, model: id }),
    proxy: async () => {},
  } as unknown as Connections;
  const f = await claudeRun(t, { connections });
  const limit = { status: "rejected", rateLimitType: "seven_day", resetsAt: Date.UTC(2026, 11, 28, 6) / 1000 };
  const { result } = await f.go({ do: [goodEdit, { refuse: { error: "rate_limit", text: "You've hit your limit", limit } }] });
  assert.equal(result.word, "VERIFIED", result.line);
  assert.equal(f.store.getSession(f.id)!.connection, "openrouter");
  assert.match(f.of("notice").at(-1).text, /^Claude is used up until .* 28 December\. Going on with Free One\.$/);
  const { blocks } = f.notes("prompt").at(-1);
  assert.match(blocks[0], HISTORY);
  assert.match(blocks[0], /Files you changed: value\.js/);
  assert.equal(blocks[1], "The model was changed. Go on where you stopped.");
});

test("signed out: he is told where to sign in, once and in plain words", { skip }, async (t) => {
  const f = await claudeRun(t);
  const { result } = await f.go({ do: [{ refuse: { error: "authentication_failed", text: "OAuth token has expired" } }] });
  assert.equal(result.word, "STOPPED");
  assert.match(result.line, /^Claude is signed out\. Open a terminal, type claude, press Enter and sign in there\. Then send your message again\./);
  assert.equal(result.limit, undefined);
  assert.equal(f.said(), "");
});

test("summing up says so, or why it did not work", { skip }, async (t) => {
  const f = await claudeRun(t);
  await f.go({ do: [{ say: "Hi." }] });
  await f.runs.compact(f.id);
  assert.equal(f.of("notice").at(-1).text, "Summed up. It goes on from here.");
  f.put(".fake-fx/no-compact", "");
  await assert.rejects(f.runs.compact(f.id), /^Error: There is nothing to sum up yet\.$/);
  assert.equal(f.said(), "Hi.");
});
