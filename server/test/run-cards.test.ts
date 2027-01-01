// Cards that wait for him, the way out of the box, asking first, steering, helpers, undo.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import test from "node:test";
import assert from "node:assert/strict";
import { Listener } from "../src/run/listener.ts";
import { fixture, skip, good, goodEdit, type Fixture } from "./run-harness.ts";

const outside = (command: string) => ({ door: ["run_outside", { command, why: "the job needs it" }] });
const card = (f: Fixture, n: number) => f.until(() => f.of("ask")[n], "card " + n);
const lines = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim().split("\n").length : 0);

test("run_outside waits for his yes, runs once, and the same command needs a second yes", { skip }, async (t) => {
  const f = await fixture(t);
  const file = path.join(f.root, "outside.txt");
  const command = `echo ran >> ${file}; echo said-hi`;
  await f.runs.prompt(f.id, f.script({ do: [outside(command), outside(command), outside(command), outside(command), outside(command), outside(command)] }));
  const first = await card(f, 0);
  assert.equal(first.kind, "outside");
  assert.equal(first.command, command);
  assert.equal(f.store.getSession(f.id)!.status, "attention");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(lines(file), 0, "it ran before he answered");
  f.runs.answer(f.id, first.id, "yes");
  const second = await card(f, 1);
  assert.equal(lines(file), 1);
  assert.throws(() => f.runs.answer(f.id, first.id, "yes"), /already settled/);
  f.runs.answer(f.id, second.id, "no");
  const third = await card(f, 2);
  assert.throws(() => f.runs.answer(f.id, third.id, "all"), /Unknown choice/);
  f.runs.answer(f.id, third.id, "reply", "use the other server");
  f.runs.answer(f.id, (await card(f, 3)).id, "reply", "yes but only once");
  const last = await card(f, 4);
  assert.equal(lines(file), 2, "the same command right after it ran without a question, and the next one asks");
  f.runs.answer(f.id, last.id, "no");
  await f.until(() => f.of("turn.ended").length, "end");
  assert.equal(lines(file), 2);
  const answers = f.notes("door").map((n) => n.answer);
  assert.match(answers[0], /Exit code 0[\s\S]*said-hi/);
  assert.equal(answers[1], "He said no. Do not try another way.");
  assert.match(answers[2], /neither yes nor no: .*use the other server/);
  assert.match(answers[3], /answered: .*yes but only once.*has not run yet/);
  assert.match(answers[4], /Exit code 0/);
  assert.match(f.of("result")[0].line, /2 commands you approved ran outside the box/);
});

test("a wrong token is refused from inside the box", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [{ model: "opencode-go", token: "not-the-token" }] });
  assert.equal(f.notes("model")[0].status, 401);
});

test("one listener: each token opens only its own run", async (t) => {
  const seen: string[] = [];
  const listener = new Listener(async (_req, res, at) => {
    seen.push(at.runId + " " + at.connection + " " + at.rest);
    res.end("ok");
  });
  t.after(() => listener.close());
  const port = await listener.ready();
  const tools = { check: async () => "no", runOutside: async () => "no", askHim: async () => "no", plan: () => {} };
  let uses = "openrouter";
  const main = listener.register("one", tools, () => uses);
  const other = listener.register("two", tools, () => uses);
  const call = (url: string, token: string | null, method = "POST", body = "{}") =>
    fetch(`http://127.0.0.1:${port}${url}`, { method, body: method === "GET" ? undefined : body, headers: token ? { authorization: "Bearer " + token } : {} }).then((r) => r.status);
  assert.equal(await call("/door/one", null), 401);
  assert.equal(await call("/door/one", "x".repeat(48)), 401);
  assert.equal(await call("/door/one", other), 401);
  assert.equal(await call("/door/one", main, "GET"), 405);
  assert.notEqual(await call("/door/one", main, "POST", '"' + "x".repeat(300 * 1024) + '"'), 200);
  assert.equal(await call("/m/openrouter/v1/chat/completions", main), 200);
  assert.equal(await call("/elsewhere", main), 404);
  // Only the service the run uses right now, and it follows a model change.
  assert.equal(await call("/m/opencode-go/v1/chat/completions", main), 403);
  uses = "opencode-go";
  assert.equal(await call("/m/openrouter/v1/chat/completions", main), 403);
  listener.forget(main);
  assert.equal(await call("/m/openrouter/v1/chat/completions", main), 401);
  assert.deepEqual(seen, ["one openrouter chat/completions"]);
});

test("the door refuses a command that is too long or holds a NUL", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [outside("x".repeat(9000))] });
  assert.deepEqual(f.of("ask"), []);
  assert.match(f.notes("door")[0].answer, /under 8 KB/);
});

test("a command with characters he cannot see never reaches a card; the why is cleaned", { skip }, async (t) => {
  const f = await fixture(t);
  const hidden = ["echo \u0000", "echo \u202eis", "rm\u200b -rf x", "echo \u001b[2Kx", "ls \ufeff", "a\u2066b", "a\u061cb", "echo a\rrm"];
  await f.go({ do: hidden.map((command) => outside(command)) });
  assert.deepEqual(f.of("ask"), []);
  assert.equal(f.notes("door").length, hidden.length);
  for (const n of f.notes("door")) assert.match(n.answer, /plain characters/);
  await f.runs.prompt(f.id, f.script({ do: [{ door: ["run_outside", { command: "printf 'a\tb'\necho ok", why: "look\u202e here" }] }] }));
  const ask = await f.until(() => f.of("ask")[0], "card");
  assert.equal(ask.detail, "look here");
  f.runs.answer(f.id, ask.id, "no");
  await f.until(() => f.of("turn.ended").length === 2, "end");
});

test("Ask first shows the diff and the command, and no means no", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.setConfig(f.id, "mode", "ask");
  await f.runs.prompt(f.id, f.script({ do: [goodEdit, { sh: "echo hi" }] }));
  const edit = await card(f, 0);
  assert.equal(edit.kind, "edit");
  assert.ok(edit.diff.lines.some((l: any) => l.t === "add" && l.text.includes("part7")), JSON.stringify(edit.diff));
  assert.deepEqual(edit.options.map((o: any) => o.label), ["Yes", "Yes to all this turn", "No"]);
  assert.equal(f.read("value.js"), good);
  f.runs.answer(f.id, edit.id, "no");
  const command = await card(f, 1);
  assert.equal(command.command, "echo hi");
  f.runs.answer(f.id, command.id, "yes");
  await f.until(() => f.of("turn.ended").length, "end");
  assert.equal(f.read("value.js"), good);
  // fx first starts with the message, already in this mode.
  const resumed = f.notes("session/new").at(-1);
  assert.deepEqual(resumed.argv, ["acp", "--permission-mode", "ask"]);
  assert.equal(f.notes("config").filter((c) => c.id === "mode").length, 0);

  await f.runs.prompt(f.id, f.script({ do: [goodEdit, { write: ["b.txt", "b\n"] }] }));
  f.runs.answer(f.id, (await card(f, 2)).id, "all");
  await f.until(() => f.of("turn.ended").length === 2, "second end");
  assert.equal(f.of("ask").length, 3);
  assert.equal(f.read("b.txt"), "b\n");
});

test("Whole computer runs without the box", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.setConfig(f.id, "mode", "full-access");
  const file = path.join(f.root, "unboxed.txt");
  await f.go({ do: [{ sh: `echo x > ${file}` }] });
  assert.ok(fs.existsSync(file));
  assert.deepEqual(f.notes("session/new").at(-1).argv.slice(0, 3), ["acp", "--permission-mode", "full-access"]);
});

test("in Auto nothing outside the project can be written", { skip }, async (t) => {
  const f = await fixture(t);
  const file = path.join(f.root, "escaped.txt");
  await f.go({ do: [{ sh: `echo x > ${file}` }] });
  assert.ok(!fs.existsSync(file));
  assert.deepEqual(f.notes("session/new")[0].argv, ["acp", "--permission-mode", "full-access"]);
});

test("steering reaches the turn", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { steered: true }] }));
  await f.until(() => f.of("message.delta").length, "working");
  f.runs.steer(f.id, "make it blue");
  await f.until(() => f.of("turn.ended").length, "end");
  assert.equal(f.of("turn.steered")[0].text, "make it blue");
  assert.ok(f.of("message.delta").some((m) => m.text === "steered: make it blue"));
});

test("a steer fx refuses goes out as the next prompt of the same turn", { skip }, async (t) => {
  const f = await fixture(t, { flags: ["refuse-steer"] });
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { sleep: 400 }] }));
  await f.until(() => f.of("message.delta").length, "working");
  f.runs.steer(f.id, "also this");
  await f.until(() => f.of("turn.ended").length, "end");
  assert.deepEqual(f.notes("prompt").map((p) => p.text).slice(1), ["also this"]);
  assert.equal(f.of("turn.ended").length, 1);
});

test("a second prompt while one runs is refused", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ hang: true }] }));
  await assert.rejects(f.runs.prompt(f.id, "two"), /already working/);
  await assert.rejects(f.runs.compact(f.id), /busy/);
});

test("helpers show up, say what they do and report", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [{ helper: { name: "scout-1", profile: "scout", task: "find it", output: "found it", ms: 1300 } }] });
  const seen = f.of("helper");
  assert.equal(seen[0].state, "working");
  assert.equal(seen[0].role, "scout");
  assert.ok(seen.some((h) => h.doing === "Reading value.js"), JSON.stringify(seen));
  assert.equal(seen.at(-1).state, "done");
  assert.equal(seen.at(-1).report, "found it");
  assert.deepEqual(f.runs.helperSteps(f.id, "scout-1").steps, [{ tool: "read_file", text: "Reading value.js" }]);
});

test("the plan from the door and from fx both reach him", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [{ door: ["plan", { steps: [{ text: "one", state: "doing" }] }] }, { plan: [{ content: "two", status: "completed" }] }] });
  assert.deepEqual(f.of("plan").map((p) => p.steps), [[{ text: "one", state: "doing" }], [{ text: "two", state: "done" }]]);
});

test("undo puts the turn back and keeps what he changed since", { skip }, async (t) => {
  const f = await fixture(t);
  const { turnId } = await f.go({ do: [goodEdit, { write: ["added.js", "export const a = 1;\n"] }, { write: ["other.js", "export const b = 1;\n"] }] });
  f.put("other.js", "// his own edit\n");
  assert.deepEqual((await f.runs.changes(f.id, turnId)).files.map((x) => x.path).sort(), ["added.js", "other.js", "value.js"]);
  assert.ok((await f.runs.diff(f.id, "all", "value.js")).lines.length);
  const done = await f.runs.undo(f.id, turnId);
  assert.equal(done.ok, false);
  assert.deepEqual(done.kept.map((k: any) => k.path ?? k), ["other.js"]);
  assert.equal(f.read("value.js"), good);
  assert.equal(f.read("other.js"), "// his own edit\n");
  assert.ok(!fs.existsSync(path.join(f.project, "added.js")));
  assert.equal(f.of("result").at(-1).undo.done.kept.length, 1);
});

test("one file can be undone by itself, and not while the run works", { skip }, async (t) => {
  const f = await fixture(t);
  const { turnId } = await f.go({ do: [goodEdit, { write: ["added.js", "export const a = 1;\n"] }] });
  await f.runs.undo(f.id, turnId, "added.js");
  assert.ok(!fs.existsSync(path.join(f.project, "added.js")));
  assert.match(f.read("value.js"), /part7/);
  await f.runs.prompt(f.id, f.script({ do: [{ hang: true }] }));
  await assert.rejects(f.runs.undo(f.id, turnId), /Wait for the run/);
});
