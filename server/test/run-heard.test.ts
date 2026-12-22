// What stands in the chat as his words, the agent has had, or gets with his next message. Nothing he says is lost.
import test from "node:test";
import assert from "node:assert/strict";
import { claudeRun } from "./claude-kit.ts";
import { fixture, skip, type Fixture } from "./run-harness.ts";

const run = (f: Pick<Fixture, "runs" | "id">) => (f.runs as any).runs.get(f.id);
const sent = (f: Pick<Fixture, "notes">): string[] => f.notes("prompt").map((p) => p.blocks.join("\n"));
/** The events that carry his words or begin and end the work, in the order of the log. */
const order = (f: Pick<Fixture, "events">) => f.events.filter((e) => /^(user\.message|turn\.(started|steered|ended))$/.test(e.type)).map((e) => [e.type, e.data.text ?? e.data.stopReason].filter(Boolean).join(": "));

test("stopped before it left: the next message brings it along, once", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("First.");
  const { agent } = run(f);
  const login = agent.login;
  agent.login = () => new Promise((done) => setTimeout(done, 500));
  await f.runs.prompt(f.id, "Second.");
  await f.runs.steer(f.id, "And this.");
  await new Promise((done) => setTimeout(done, 300));
  f.runs.cancel(f.id);
  await run(f).finished;
  assert.equal(sent(f).length, 1, "nothing has left");
  await f.runs.prompt(f.id, "Third.");
  await new Promise((done) => setTimeout(done, 200));
  f.runs.cancel(f.id);
  await run(f).finished;
  assert.equal(sent(f).length, 1, "nor now");
  agent.login = login;
  await f.go("Fourth.");
  await f.go("Fifth.");
  const [, fourth, fifth] = sent(f);
  assert.match(fourth!, /^\[Stolos, not the user\][^\n]*may not have reached you[^\n]*\n\nSecond\.\n\nAnd this\.\n\nThird\.\nFourth\./);
  assert.match(fifth!, /^Fifth\./);
  assert.deepEqual(f.of("notice"), [], "he stopped it himself, so there is nothing to tell him");
});

test("words that Stop overtook go along with the next message", { skip }, async (t) => {
  const f = await claudeRun(t);
  const done = f.go({ do: [{ say: "Working." }, { sleep: 60_000 }] });
  await f.until(() => f.said(), "the work");
  await f.runs.steer(f.id, "Use the blue one.");
  await f.until(() => f.notes("steer").length, "his words");
  f.runs.cancel(f.id);
  await done;
  await f.go("Go on.");
  assert.match(sent(f).at(-1)!, /may not have reached you[^\n]*\n\nUse the blue one\.\nGo on\./);
  await f.go("And now?");
  assert.doesNotMatch(sent(f).at(-1)!, /blue/);
});

test("what he adds after Stop is his next message", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { hang: true }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  f.runs.cancel(f.id);
  await Promise.all([f.runs.steer(f.id, "Do the other thing."), f.runs.steer(f.id, "Quickly.")]);
  await f.until(() => f.of("turn.ended").length === 2, "the second work");
  assert.deepEqual(order(f).slice(2), ["turn.ended: cancelled", "user.message: Do the other thing.", "turn.started", "turn.steered: Quickly.", "turn.ended: end_turn"]);
  assert.match(sent(f).at(-1)!, /Do the other thing\.[\s\S]*Quickly\./);
});

test("the work has just ended as he sends: his words begin the next", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("Hello.");
  await f.runs.steer(f.id, "One more thing.");
  await f.until(() => f.of("turn.ended").length === 2, "the second work");
  assert.deepEqual(order(f).slice(3), ["user.message: One more thing.", "turn.started", "turn.ended: end_turn"]);
});

test("what he adds while the engine starts stands after his message, and is part of it", { skip }, async (t) => {
  const f = await fixture(t);
  const first = f.runs.prompt(f.id, "Build it.");
  const added = f.runs.steer(f.id, "In blue.");
  await Promise.all([first, added]);
  await run(f).finished;
  assert.deepEqual(order(f), ["user.message: Build it.", "turn.started", "turn.steered: In blue.", "turn.ended: end_turn"]);
  assert.match(sent(f).join("\n"), /Build it\.[\s\S]*In blue\./);
});

test("an engine that cannot start refuses both, so both are still his to send", { skip }, async (t) => {
  const f = await fixture(t);
  run(f) ?? f.runs.warm(f.id);
  await run(f).agent.close();
  run(f).agent.ensure = () => new Promise((_, no) => setTimeout(() => no(new Error("no engine")), 50));
  const [first, added] = await Promise.allSettled([f.runs.prompt(f.id, "Build it."), f.runs.steer(f.id, "In blue.")]);
  assert.deepEqual([first.status, added.status], ["rejected", "rejected"]);
  assert.deepEqual(order(f), []);
});
