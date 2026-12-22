// Stop, close and remove at awkward moments: nothing may work on, crash or claim more afterwards.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { Asks } from "../src/run/asks.ts";
import { Outside } from "../src/run/outside.ts";
import { fixture, skip, good, bad, goodEdit, type Fixture } from "./run-harness.ts";

const HOLD = { do: [{ door: ["run_outside", { command: "true", why: "wait here" }] }] };
const of = (f: Fixture, id: string, type: string): any[] => f.events.filter((e) => e.sessionId === id && e.type === type).map((e) => e.data);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const card = (f: Fixture, id = f.id) => f.until(() => of(f, id, "ask")[0], "card");
const ended = (f: Fixture, id = f.id) => f.until(() => of(f, id, "turn.ended")[0], "end");
// From outside the box: its own process numbers mean nothing here.
const alive = (f: Fixture) => fs.readdirSync("/proc").filter((pid) => {
  try {
    const line = fs.readFileSync("/proc/" + pid + "/cmdline", "utf8");
    return line.includes("fake-acp") && line.includes(f.project);
  } catch {
    return false;
  }
});

test("Stop while the sign-in is being renewed sends nothing to fx afterwards", { skip }, async (t) => {
  const f = await fixture(t);
  const file = path.join(f.project, ".fake-fx", "home", "chatgpt-auth.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ expires_at_ms: Date.now() + 30 * 86_400_000 }));
  process.env.FAKE_LOGIN_FILE = file;
  t.after(() => delete process.env.FAKE_LOGIN_FILE);
  f.runs.warm(f.id);
  await f.until(() => f.notes("session/new").length, "fx");
  fs.writeFileSync(file, JSON.stringify({ expires_at_ms: 0 }));
  fs.writeFileSync(file + ".slow", "");
  fs.writeFileSync(file + ".renews", "");
  await f.runs.prompt(f.id, f.script({ do: [goodEdit] }));
  await sleep(200);
  f.runs.cancel(f.id);
  await ended(f);
  await sleep(2000);
  assert.deepEqual(f.notes("prompt"), []);
});

test("removing a running run leaves no timer behind that fails later", { skip }, async (t) => {
  const f = await fixture(t, { idleMs: 100 });
  await f.runs.prompt(f.id, f.script(HOLD));
  await card(f);
  await f.runs.remove(f.id);
  await sleep(500);
});

test("a run whose folder is gone can still be removed", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("hello");
  fs.rmSync(f.project, { recursive: true, force: true });
  assert.equal(await f.runs.remove(f.id), true);
});

test("removing a run while fx is starting leaves no fx", { skip }, async (t) => {
  const f = await fixture(t);
  f.runs.warm(f.id);
  await f.until(() => alive(f).length, "fx seen");
  await f.runs.remove(f.id);
  const again = (await f.runs.create(f.projectId)).session.id;
  const prompt = f.runs.prompt(again, "hello").catch(() => {});
  await f.runs.remove(again);
  await prompt;
  const other = (await f.runs.create(f.projectId)).session.id;
  f.runs.warm(other);
  await f.runs.close(other);
  await sleep(3000);
  assert.deepEqual(alive(f), []);
});

test("a run removed while his files are looked at starts no engine again", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("First.");
  const { agent } = (f.runs as any).runs.get(f.id);
  let starts = 0;
  agent.login = async () => void starts++;
  await f.runs.prompt(f.id, "Second.");
  await f.runs.remove(f.id);
  assert.equal(starts, 0);
});

test("a turn that waited works from the files and the mode as they are then", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [HOLD.do[0], { write: ["note.txt", "new words\n"] }] }));
  const ask = await card(f);
  f.put("note.txt", "old words\n");
  const b = (await f.runs.create(f.projectId)).session.id;
  await f.runs.prompt(b, "read note.txt");
  f.runs.steer(b, "and be short");
  await f.runs.setConfig(b, "mode", "ask");
  f.runs.answer(f.id, ask.id, "no");
  await ended(f, b);
  const sent = f.notes("prompt").at(-1);
  assert.match(sent.blocks.join("\n"), /new words/);
  assert.match(sent.blocks.join("\n"), /and be short/);
  assert.deepEqual(f.notes("steer"), []);
  assert.ok(f.notes("session/new").at(-1).argv.includes("ask") || f.notes("session/resume").at(-1).argv.includes("ask"));
});

test("steering taken during the check before the change is still sent", { skip }, async (t) => {
  const f = await fixture(t, { value: "bad" });
  f.put("package.json", JSON.stringify({ type: "module", scripts: { test: "sleep 1; node --test" } }));
  await f.runs.prompt(f.id, f.script({ do: [{ write: ["other.js", "export const x = 1;\n"] }] }));
  await f.until(() => f.of("check").some((c) => c.when === "before"), "before check");
  f.runs.steer(f.id, "also say goodbye");
  await ended(f);
  assert.ok(f.notes("prompt").some((n) => n.text === "also say goodbye"), JSON.stringify(f.notes("prompt")));
});

test("Stop right after yes runs nothing", async () => {
  const file = path.join(fs.mkdtempSync("/tmp/o-"), "ran");
  const stop = new AbortController();
  let id = "";
  const spy = new Asks((type, data: any) => type === "ask" && (id = data.id), () => {});
  const outside = new Outside(path.dirname(file), spy);
  const done = outside.run("touch " + file, "", stop.signal);
  spy.answer(id, "yes");
  queueMicrotask(() => queueMicrotask(() => stop.abort()));
  await done;
  await sleep(200);
  assert.equal(fs.existsSync(file), false);
  assert.equal(outside.count, 0);
});

test("Check now does not turn a stopped result into a verified one", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [goodEdit, { hang: true }] }));
  await f.until(() => f.read("value.js").includes("part7"), "edit");
  f.runs.cancel(f.id);
  await ended(f);
  await f.runs.check(f.id);
  assert.deepEqual(f.of("result").map((r) => r.word), ["STOPPED"]);
});

test("Check now after he changed something himself answers for the files as they are", { skip }, async (t) => {
  const f = await fixture(t);
  f.put("package.json", '{"type":"module"}');
  f.put("value.test.js", "");
  const { result } = await f.go({ do: [goodEdit] });
  assert.equal(result.word, "UNCHECKED", result.line);
  f.put("other.js", "export const x = 1;\n");
  await f.runs.check(f.id, "node --check value.js");
  const now = f.of("result").at(-1);
  assert.equal(now.word, "VERIFIED", now.line);
  assert.match(now.reason, /The files have changed since that answer; this is about how they are now\.$/);
});

const connections = {
  list: async () => ["chatgpt", "opencode-go"].map((id) => ({ id, name: id, state: "ready" })),
  fxModel: (service: string, model: string) => ({ provider: service === "chatgpt" ? "codex" : service, model }),
  fxSettings: async () => ({ json: { providers: {}, models: {} }, env: [] }),
};
const starts = (f: Fixture) => f.notes().filter((n) => n.kind === "session/new" || n.kind === "session/resume");

test("a service or a mode picked while fx starts is what the message goes out with", { skip }, async (t) => {
  const f = await fixture(t, { connections: connections as never });
  for (const wait of [0, 30, 60, 120]) {
    for (const what of ["service", "mode"]) {
      const { id } = (await f.runs.create(f.projectId)).session;
      await f.runs.setModel(id, { connection: "chatgpt", model: "gpt-6-luna" });
      f.runs.warm(id);
      await sleep(wait);
      if (what === "service") await f.runs.setModel(id, { connection: "opencode-go", model: "free" });
      else await f.runs.setConfig(id, "mode", "ask");
      await f.runs.prompt(id, "hello");
      await ended(f, id);
      const [args, picked] = what === "service" ? ["full-access --provider opencode-go --model free", ["opencode-go", "free"]] : ["ask --provider codex --model gpt-6-luna", ["chatgpt", "gpt-6-luna"]];
      assert.equal(starts(f).at(-1).argv.slice(2).join(" "), args, what + " after " + wait + " ms");
      const { connection, model } = f.store.getSession(id)!;
      assert.deepEqual([connection, model], picked, what + " after " + wait + " ms");
    }
  }
});

test("a service picked in the last moment of a start is not overwritten by what fx reports", { skip }, async (t) => {
  let held: (() => void) | null = null;
  let hold = false;
  // The start asks once more what is connected before it tells fx the model.
  const slow = { ...connections, list: async () => {
    if (hold) await new Promise<void>((go) => ((hold = false), (held = go)));
    return connections.list();
  } };
  const f = await fixture(t, { connections: slow as never });
  await f.runs.setModel(f.id, { connection: "chatgpt", model: "gpt-6-luna" });
  hold = true;
  f.runs.warm(f.id);
  await f.until(() => held, "the end of the start");
  const picking = f.runs.setModel(f.id, { connection: "opencode-go", model: "free" });
  await sleep(50);
  held!();
  await picking;
  await f.go("hello");
  assert.deepEqual(starts(f).map((n) => n.argv.slice(3).join(" ")), ["--provider codex --model gpt-6-luna", "--provider opencode-go --model free"]);
  const { connection, model } = f.store.getSession(f.id)!;
  assert.deepEqual([connection, model], ["opencode-go", "free"]);
});

test("fx is started on the picked model, so a saved run does not ask for the sign-in of its old service", { skip }, async (t) => {
  const f = await fixture(t, { connections: connections as never });
  const started = () => starts(f).map((n) => [n.kind, n.argv.slice(3).join(" ")]);
  await f.runs.setModel(f.id, { connection: "chatgpt", model: "gpt-6-luna" });
  await f.go({ do: [{ say: "hi" }] });
  await f.runs.setModel(f.id, { connection: "opencode-go", model: "free" });
  await f.go({ do: [{ say: "hi again" }] });
  assert.deepEqual(started(), [["session/new", "--provider codex --model gpt-6-luna"], ["session/resume", "--provider opencode-go --model free"]]);
});

test("a mode picked while it works says when it starts", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ hang: true }] }));
  await f.until(() => f.notes("prompt").length, "the prompt");
  await f.runs.setConfig(f.id, "mode", "ask");
  assert.deepEqual(f.of("notice").map((n) => n.text), ["Ask first starts with your next message. What is running now goes on with Auto; Stop ends it."]);
  f.runs.cancel(f.id);
  await ended(f);
  await f.runs.setConfig(f.id, "mode", "auto");
  assert.equal(f.of("notice").length, 1);
});

test("an Ask first card shows the whole command, with hidden characters made visible", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.setConfig(f.id, "mode", "ask");
  const long = "echo \u202e" + "a".repeat(100_000) + " END";
  await f.runs.prompt(f.id, f.script({ do: [{ sh: long }] }));
  const ask = await card(f);
  assert.ok(ask.command.startsWith("echo \\u202e"), ask.command.slice(0, 40));
  assert.ok(ask.command.endsWith(" END"));
  f.runs.answer(f.id, ask.id, "no");
  await ended(f);
});

test("during Undo the run is busy, and closing waits for a check", { skip }, async (t) => {
  const f = await fixture(t);
  const { turnId } = await f.go({ do: [{ write: ["value.js", bad] }, { write: ["value.js", good] }, { write: ["n.txt", "x\n"] }] });
  const undo = f.runs.undo(f.id, turnId);
  await assert.rejects(f.runs.prompt(f.id, "hello"), /busy/);
  await undo;
  const check = f.runs.check(f.id, "sleep 1");
  await f.runs.close(f.id);
  assert.equal(f.of("check").at(-1).state === "running", false);
  await check;
});
