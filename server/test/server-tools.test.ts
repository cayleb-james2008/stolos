// His tool servers as a run uses them: when he is asked, what his answer is worth and what the agent hears.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Asks } from "../src/run/asks.ts";
import { ServerTools } from "../src/run/server-tools.ts";
import { Store } from "../src/store.ts";
import type { Found } from "../src/tool-servers/found.ts";
import { ToolServers } from "../src/tool-servers/servers.ts";
import { serveTools } from "./fixtures/fake-tools.mjs";
import { toAgent } from "../../opencode/gui/words.ts";

type Test = { after: (fn: () => unknown) => void };
const FAKE = path.join(import.meta.dirname, "fixtures", "fake-tools.mjs");
const never = () => new AbortController().signal;

/** One computer with one server on it, and runs on it. */
function computer(t: Test, spec?: Extract<Found, { spec: unknown }>["spec"]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "server-tools-"));
  const open: ServerTools[] = [];
  t.after(async () => {
    await Promise.all(open.map((tools) => tools.close()));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const log = path.join(dir, "log");
  const store = new Store(dir);
  const servers = new ToolServers(store, () => [{ name: "blender", spec: spec ?? { command: [process.execPath, FAKE], env: { FAKE_LOG: log } } }]);
  const asked = (method: string) => fs.readFileSync(log, "utf8").trim().split("\n").filter((line) => JSON.parse(line).method === method).length;
  const run = async ({ mode = "auto", alone = false, ports = {} as Record<number, number> } = {}) => {
    const cards: any[] = [];
    const asks = new Asks((type, data) => void (type === "ask" && cards.push(data)), () => {});
    const now = { mode, grant: { all: false }, stop: new AbortController(), running: true };
    const kept: any[] = [];
    const tools = new ServerTools({
      servers, asks,
      turn: () => (now.running ? ({ signal: now.stop.signal } as any) : null),
      mode: () => now.mode, grant: () => now.grant, alone: () => alone,
      outside: async (port) => ports[port] ?? null,
      keep: (_server, _tool, answer) => void kept.push(answer),
    });
    open.push(tools);
    const offered = await tools.offered();
    /** What the agent hears. */
    const call = async (tool: string, args: object = {}, left = never()) => {
      const { content, isError } = await tools.served("blender")!.call(tool, args, left);
      return (isError ? "! " : "") + (content as any[]).map((part) => part.text ?? part.type).join(" | ");
    };
    /** He answers the card that is open, or the next one. */
    const answer = async (choice: string, text?: string) => {
      while (!cards.length) await new Promise((done) => setTimeout(done, 5));
      const card = cards.shift();
      asks.answer(card.id, choice, text);
      return card;
    };
    return { offered, call, answer, cards, now, kept, tools };
  };
  return { store, servers, run, asked };
}

test("the first use asks once, and his yes holds for this run", async (t) => {
  const pc = computer(t);
  const run = await pc.run();
  assert.deepEqual(run.offered, ["blender"]);
  const both = Promise.all([run.call("move", { name: "chair" }), run.call("look")]);
  const card = await run.answer("run");
  assert.equal(card.kind, "tool");
  assert.equal(card.title, "Use Blender?");
  assert.match(card.detail, /on your computer, outside the box\. First step: move \{"name":"chair"\}/);
  assert.deepEqual(await both, ['Moved {"name":"chair"}', "Here it is. | image"], "two calls at once are one question");
  assert.equal(await run.call("fail"), "! Blender is not open.");
  assert.equal(run.cards.length, 0);
  assert.equal(pc.asked("started"), 2, "once to read its list, once for this run");
  assert.equal(run.kept.length, 3, "every answer is offered to the screen");
  const next = await pc.run();
  const again = next.call("look");
  await next.answer("run");
  await again;
});

test("always holds for every run, and off hides it", async (t) => {
  const pc = computer(t);
  const run = await pc.run();
  const first = run.call("look");
  await run.answer("always");
  await first;
  assert.equal(pc.store.toolUse("blender"), "always");
  const next = await pc.run();
  assert.equal(await next.call("look"), "Here it is. | image");
  assert.equal(next.cards.length, 0);
  pc.servers.setUse("blender", "off");
  const last = await pc.run();
  assert.deepEqual(last.offered, []);
  assert.equal(last.tools.served("blender"), null);
});

test("a no holds in this run; a no with words may be a condition, so the next call asks again", async (t) => {
  const pc = computer(t);
  const run = await pc.run();
  const first = run.call("move");
  await run.answer("no");
  assert.match(await first, /^! The user said no to Blender in this run\./);
  assert.match(await run.call("look"), /said no/);
  assert.equal(run.cards.length, 0);
  assert.equal(pc.asked("tools/call"), 0);
  const other = await pc.run();
  const asked = other.call("move");
  await other.answer("no", "only after a backup");
  assert.equal(await asked, "! " + toAgent("only after a backup", true));
  const later = other.call("move");
  await other.answer("run");
  assert.match(await later, /Moved/);
});

test("a yes with something to read first counts from the next call on", async (t) => {
  const pc = computer(t), run = await pc.run();
  const first = run.call("move");
  await run.answer("reply", "yes but slowly");
  assert.match(await first, /answered: "yes but slowly"\. It has not run yet/);
  assert.match(await run.call("move"), /Moved/);
  assert.equal(run.cards.length, 0);
  const other = await pc.run(), asked = other.call("move");
  await other.answer("reply", "what does it move?");
  assert.match(await asked, /neither yes nor no/);
  const again = other.call("move");
  await other.answer("no");
  assert.match(await again, /said no/);
});

test("Ask first asks for each call, Whole computer never", async (t) => {
  const pc = computer(t);
  pc.servers.setUse("blender", "always");
  const run = await pc.run({ mode: "ask" });
  for (const choice of ["yes", "all"]) {
    const call = run.call("move", { name: "chair" });
    assert.match((await run.answer(choice)).detail, /^move \{"name":"chair"\}/);
    assert.match(await call, /Moved/);
  }
  assert.match(await run.call("move"), /Moved/, "yes to all of this turn");
  pc.servers.setUse("blender", "ask");
  const whole = await pc.run({ mode: "full-access" });
  assert.match(await whole.call("move"), /Moved/);
  assert.equal(whole.cards.length, 0);
});

test("a practice run has none of them", async (t) => {
  const pc = computer(t);
  pc.servers.setUse("blender", "always");
  assert.deepEqual((await pc.run({ alone: true })).offered, []);
});

test("Stop ends a call, and nothing runs after it", async (t) => {
  const pc = computer(t);
  pc.servers.setUse("blender", "always");
  const run = await pc.run();
  await run.call("look");
  const slow = run.call("slow");
  setTimeout(() => run.now.stop.abort(), 50);
  assert.equal(await slow, "! Stopped before it finished.");
  run.now.running = false;
  assert.match(await run.call("move"), /^! Nothing is running/);
});

test("a server of the project in the box gets an address that works on his computer", async (t) => {
  const pc = computer(t);
  pc.servers.setUse("blender", "always");
  const run = await pc.run({ ports: { 5173: 41000, 3000: 3000 } });
  assert.equal(await run.call("move", { url: "http://localhost:5173/a?b=1" }), 'Moved {"url":"http://localhost:41000/a?b=1"} | [Stolos: your server on port 5173 is http://localhost:41000 there.]');
  assert.equal(await run.call("move", { url: "http://127.0.0.1:3000/" }), 'Moved {"url":"http://localhost:3000/"}');
  assert.equal(await run.call("move", { url: "http://localhost:9222/x" }), 'Moved {"url":"http://localhost:9222/x"}', "one that is not in the box stays as it is");
  assert.equal(await run.call("move", { url: "https://example.com:5173/" }), 'Moved {"url":"https://example.com:5173/"}');
});

test("one that has forgotten the run after a restart is greeted again, once", async (t) => {
  const there = await serveTools();
  t.after(there.close);
  const pc = computer(t, { url: there.url, headers: {} });
  pc.servers.setUse("blender", "always");
  const run = await pc.run();
  await run.call("look");
  there.forget();
  assert.match(await run.call("move", { name: "chair" }), /^Moved/);
  assert.equal(there.seen.filter((msg) => msg.method === "tools/call" && msg.params.name === "move").length, 1, "done once");
});