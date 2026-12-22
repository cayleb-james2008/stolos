// His words when something fails with them in hand: the request, the app, an engine or the model service. Whatever stands
// in the chat as his, the agent has had, or gets with his next message.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { createHttpServer } from "../src/server.ts";
import { claudeRun } from "./claude-kit.ts";
import { fixture, skip, type Fixture } from "./run-harness.ts";
import { request } from "./server-kit.ts";

type Any = Pick<Fixture, "runs" | "id" | "notes" | "store" | "root">;
const run = (f: Any) => (f.runs as any).runs.get(f.id);
const sent = (f: Any): string[] => f.notes("prompt").map((p) => p.blocks.join("\n"));
const WHY = "\\[Stolos, not the user\\][^\\n]*may not have reached you[^\\n]*\\n\\n";
const no = (mark: string, why: string) => ({ mark, do: [{ refusal: "API request failed · " + why }] });
const LIMIT = "HTTP 402 · FreeUsageLimitError: The free limit is used up.";
const NO_LINE = "HTTP 400 · stolos: No connection to OpenCode Go.";
const NOT_THAT = "HTTP 400 · invalid_prompt: That was flagged.";

/** What the screen asks for, and what it hears. */
async function screen(t: { after: (fn: () => unknown) => void }, f: Any) {
  const server = createHttpServer({ runs: f.runs, store: f.store, staticDir: f.root, port: 1 });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => (console.error("closing the server"), server.closeAllConnections(), server.close()));
  setTimeout(() => console.error("open: " + process.getActiveResourcesInfo().join(" ")), 20_000).unref();
  const { port } = server.address() as { port: number };
  return async (action: string, body: object, headers = {}) => {
    const res = await request(port, "POST", "/api/sessions/" + f.id + "/" + action, { headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    return { status: res.status, ...JSON.parse(res.text) };
  };
}

test("words that cannot be added are refused, and every run lives on", { skip }, async (t) => {
  const f = await claudeRun(t);
  console.error("step 1 " + Date.now());
  const post = await screen(t, f);
  console.error("step 2 " + Date.now());
  assert.equal((await post("prompt", { text: f.script({ do: [{ say: "working" }, { sleep: 60_000 }] }) })).status, 200);
  console.error("step 3 " + Date.now());
  await f.until(() => f.said(), "the work");
  console.error("step 4 " + Date.now());
  const long = await post("steer", { text: "x".repeat(70_000) });
  console.error("step 5 " + Date.now());
  assert.deepEqual([long.status, long.error], [400, "Steer message too large"]);
  console.error("step 6 " + Date.now());
  assert.deepEqual((await post("steer", { text: "In blue." })), { status: 200, ok: true });
  console.error("step 7 " + Date.now());
  await post("cancel", {});
  console.error("step 8 " + Date.now());
  const [late] = await Promise.all([post("steer", { text: "And this." }), post("remove", {})]);
  console.error("step 9 " + Date.now());
  assert.ok(late.status >= 400, "the run is gone, so nothing took them");
  console.error("step 10 " + Date.now());
});

test("words added to a start that fails are refused with it", { skip }, async (t) => {
  const f = await claudeRun(t);
  fs.writeFileSync(path.join(f.login, ".how"), "paid-key");
  const post = await screen(t, f);
  const first = post("prompt", { text: "Build it." });
  const added = post("steer", { text: "In blue." });
  for (const { status, error } of await Promise.all([first, added])) {
    assert.ok(status >= 400);
    assert.match(error, /without a Claude plan/);
  }
});

test("the same request asked again is not done again", { skip }, async (t) => {
  const f = await fixture(t);
  const post = await screen(t, f);
  const ask = (text: string, id: string) => post("prompt", { text }, { "x-request-id": id });
  const [one, two] = await Promise.all([ask("Build it.", "a"), ask("Build it.", "a")]);
  assert.equal(one.status, 200);
  assert.deepEqual(two, one, "the second hears what the first one did");
  await run(f).finished;
  assert.deepEqual(await ask("Build it.", "a"), one, "also when the work is over");
  assert.equal(f.of("user.message").length, 1);
  assert.equal((await ask("Build it.", "b")).status, 200);
  await run(f).finished;
  assert.equal(f.of("user.message").length, 2, "he may well say the same thing twice");
});

test("the app goes down with his words: they go along with the next message", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("First.");
  const { agent } = run(f);
  const { login } = agent;
  agent.login = () => new Promise(() => {});
  await f.runs.prompt(f.id, "Second.");
  await f.runs.steer(f.id, "And this.");
  const after = f.make();
  await after.runs.prompt(f.id, "Third.");
  await run({ ...f, runs: after.runs }).finished;
  assert.match(sent(f).at(-1)!, new RegExp("^" + WHY + "Second\\.\\n\\nAnd this\\.\\nThird\\."));
  agent.login = login;
});

test("an engine that dies before it has his message", { skip }, async (t) => {
  const f = await claudeRun(t);
  await f.go("Hello.");
  f.put(".fake-fx/die", "");
  const { end } = await f.go("Rename the file.");
  assert.equal(end.stopReason, "connection_lost");
  await f.go("Go on.");
  assert.match(sent(f).at(-1)!, new RegExp("^" + WHY + "Rename the file\\.\\nGo on\\."));
  await f.go("Thanks.");
  assert.match(sent(f).at(-1)!, /^Thanks\./);
});

test("an engine that dies with what he added", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { steered: true }, { exit: true }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  await f.runs.steer(f.id, "In blue.");
  await run(f).finished;
  assert.equal(f.notes("steer").length, 1, "it had them");
  await f.go("Go on.");
  assert.match(sent(f).at(-1)!, /\n\nIn blue\.\nGo on\./);
});

test("a used-up plan or no connection: the model has not had his request, so it comes along until it has", { skip }, async (t) => {
  const f = await fixture(t);
  for (const [mark, why] of [["ONE", LIMIT], ["TWO", NO_LINE], ["THREE", LIMIT]]) {
    assert.equal((await f.go(no(mark!, why!))).end.stopReason, "refusal");
  }
  await f.go("Go on.");
  await f.go("Thanks.");
  const [, , third, fourth, fifth] = sent(f);
  assert.match(third!, new RegExp("^" + WHY + "[^]*ONE[^]*TWO[^]*THREE"));
  assert.match(fourth!, new RegExp("^" + WHY + "[^]*ONE[^]*TWO[^]*THREE[^]*\\nGo on\\."));
  assert.match(fifth!, /^Thanks\./);
  assert.deepEqual(f.of("notice"), [], "the result says why it stopped");
});

test("words turned down twice for what they say do not stand in the way of new ones", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go(no("ONE", NOT_THAT));
  await f.go(no("TWO", NOT_THAT));
  await f.go("Then something else.");
  const [, second, third] = sent(f);
  assert.match(second!, /ONE[^]*TWO/, "it may not have been the words, so they get another try");
  assert.match(third!, /TWO[^]*something else/);
  assert.doesNotMatch(third!, /ONE/);
});

test("a message turned down for what it says does not take along what the model never had", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go(no("ONE", LIMIT));
  await f.go(no("TWO", NOT_THAT));
  await f.go(no("THREE", NOT_THAT));
  await f.go("Then something else.");
  const [, , third, fourth] = sent(f);
  assert.match(third!, /ONE[^]*TWO[^]*THREE/);
  assert.match(fourth!, /THREE[^]*something else/);
  assert.doesNotMatch(fourth!, /ONE|TWO/, "turned down twice by now, both of them");
});

test("another engine gets every word it has to act on", { skip }, async (t) => {
  const long = (mark: string) => "a ".repeat(5000) + mark + " b".repeat(5000);
  const f = await claudeRun(t);
  const done = f.go({ do: [{ say: "Working." }, { sleep: 60_000 }] });
  await f.until(() => f.said(), "the work");
  run(f).agent.engine.steer = () => Promise.reject(new Error("not taken"));
  await f.runs.steer(f.id, long("THE-MIDDLE"));
  f.runs.cancel(f.id);
  await done;
  f.store.updateSession(f.id, { connection: undefined, model: undefined });
  await f.go("Go on.");
  assert.match(sent(f).at(-1)!, new RegExp("going on without you[^]*" + WHY + "a a [^]*THE-MIDDLE[^]*\\nGo on\\."));
  await f.go("Thanks.");
  assert.doesNotMatch(sent(f).at(-1)!, /THE-MIDDLE/);
});
