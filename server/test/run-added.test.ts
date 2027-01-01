// What he adds while it works waits until the engine has taken it, and his Stop sends it on by itself.
import test from "node:test";
import assert from "node:assert/strict";
import { handover } from "../src/run/handover.ts";
import { cutOff, unheardIn } from "../src/run/heard.ts";
import { claudeRun } from "./claude-kit.ts";
import { fixture, skip, type Fixture } from "./run-harness.ts";

const run = (f: Pick<Fixture, "runs" | "id">) => (f.runs as any).runs.get(f.id);
const sent = (f: Pick<Fixture, "notes">): string[] => f.notes("prompt").map((p) => p.blocks.join("\n"));
const ends = (f: Pick<Fixture, "of">, n: number) => () => f.of("turn.ended").length === n;
const log = (f: Pick<Fixture, "events">) => f.events.filter((e) => /^(user\.message|turn\.(steered|taken|ended))$/.test(e.type));
const times = (text: string, part: string) => text.split(part).length - 1;

test("it waits until fx has taken it, and says so then", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ sleep: 700 }, { say: "done" }] }));
  await f.until(() => f.notes("prompt").length, "the work");
  await f.runs.steer(f.id, "also check the cart");
  await f.until(() => f.notes("steer").length, "his words at fx");
  assert.deepEqual(f.of("turn.taken"), [], "fx has not come to it yet");
  await f.until(ends(f, 1), "the end");
  const [steered] = f.of("turn.steered");
  assert.ok(steered.id);
  assert.deepEqual(f.of("turn.taken").flatMap((e) => e.ids), [steered.id]);
  assert.equal(f.of("user.message").length, 1, "taken, so nothing is sent again");
});

test("Stop sends what no engine had taken as his next message, once, by itself", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { hang: true }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  await f.runs.steer(f.id, "also check the cart");
  await f.runs.steer(f.id, "and the frost dates");
  await f.until(() => f.notes("steer").length === 2, "both at fx");
  f.runs.cancel(f.id);
  await f.until(ends(f, 2), "the second work");
  const ids = f.of("turn.steered").map((e) => e.id);
  const next = f.of("user.message")[1]!;
  assert.equal(next.text, "also check the cart\n\nand the frost dates");
  assert.deepEqual(next.again, ids);
  assert.deepEqual(log(f).map((e) => [e.type, e.data.stopReason].filter(Boolean).join(" ")), ["user.message", "turn.steered", "turn.steered", "turn.ended cancelled", "user.message", "turn.ended end_turn"]);
  assert.equal(times(sent(f).at(-1)!, "also check the cart"), 1, sent(f).at(-1));
  assert.doesNotMatch(handover(run(f).log)!, /while you worked/);
  await f.go("And now?");
  assert.doesNotMatch(sent(f).at(-1)!, /cart/);
});

test("a second Stop ends what was sent on", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { hang: true }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  await f.runs.steer(f.id, f.script({ do: [{ say: "second" }, { hang: true }] }));
  f.runs.cancel(f.id);
  await f.until(() => f.of("message.delta").length > 1, "the second work");
  f.runs.cancel(f.id);
  await f.until(ends(f, 2), "both ends");
  await new Promise((done) => setTimeout(done, 300));
  assert.deepEqual(f.of("turn.ended").map((e) => e.stopReason), ["cancelled", "cancelled"]);
  assert.equal(f.of("user.message").length, 2);
});

test("closing the run sends nothing on; the words ride along with his next message, taken then", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { hang: true }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  await f.runs.steer(f.id, "also check the cart");
  await f.runs.close(f.id);
  assert.equal(f.of("user.message").length, 1);
  assert.match(f.of("turn.ended")[0]!.unheard.join(), /also check the cart/);
  assert.deepEqual(f.of("turn.taken"), [], "it still waits");
  await f.go("Go on.");
  assert.deepEqual(f.of("turn.taken").flatMap((e) => e.ids), [f.of("turn.steered")[0]!.id]);
});

test("a kill just after Stop's message leaves the words once, not twice", () => {
  const ev = (type: string, data: Record<string, unknown>) => ({ type, data }) as never;
  const before = [ev("user.message", { text: "go" }), ev("turn.steered", { text: "cart", id: "a" }), ev("turn.ended", { unheard: ["cart"] })];
  assert.deepEqual(unheardIn(before), ["cart"], "killed in between: it rides along");
  assert.deepEqual(cutOff([...before, ev("user.message", { text: "cart", again: ["a"], carried: ["cart"] })]), ["cart"]);
});

test("Claude Code: what Stop overtook is sent on by itself too", { skip }, async (t) => {
  const f = await claudeRun(t);
  const done = f.go({ do: [{ say: "Working." }, { sleep: 60_000 }] });
  await f.until(() => f.said(), "the work");
  await f.runs.steer(f.id, "Use the blue one.");
  await f.until(() => f.notes("steer").length, "his words");
  f.runs.cancel(f.id);
  await done;
  await f.until(ends(f, 2), "the second work");
  assert.equal(f.of("user.message")[1]!.text, "Use the blue one.");
  assert.equal(times(sent(f).at(-1)!, "blue"), 1, sent(f).at(-1));
  await f.go("And now?");
  assert.doesNotMatch(sent(f).at(-1)!, /blue/);
});

const PNG = { data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", mimeType: "image/png" };

test("a picture an engine cannot take in the middle waits, and goes out when the work ends", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { sleep: 700 }, { say: "done" }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  await f.runs.steer(f.id, "and this one", [PNG]);
  assert.deepEqual(f.of("turn.steered")[0].images.map((i: any) => i.mimeType), ["image/png"]);
  await new Promise((done) => setTimeout(done, 100));
  assert.deepEqual(f.of("turn.taken"), [], "it waits");
  await f.until(ends(f, 1), "the end");
  assert.equal(f.notes("steer").length, 0);
  assert.equal(f.notes("prompt").at(-1).images, 1);
  assert.match(sent(f).at(-1)!, /and this one/);
  assert.deepEqual(f.of("turn.taken").flatMap((e) => e.ids), [f.of("turn.steered")[0].id]);
});

test("and after a Stop it goes out with the picture, by itself", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { hang: true }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  await f.runs.steer(f.id, "", [PNG]);
  f.runs.cancel(f.id);
  await f.until(ends(f, 2), "the second work");
  assert.equal(f.of("user.message")[1].images.length, 1);
  assert.equal(f.notes("prompt").at(-1).images, 1);
  await f.go("And now?");
  assert.doesNotMatch(sent(f).at(-1)!, /picture/);
});

test("Claude Code takes a picture in the middle of its work", { skip }, async (t) => {
  const f = await claudeRun(t);
  const done = f.go({ do: [{ say: "Working." }, { sleep: 800 }, { steered: true }] });
  await f.until(() => f.said(), "the work");
  await f.runs.steer(f.id, "Like this.", [PNG]);
  await done;
  const [steer] = f.notes("steer");
  assert.deepEqual([steer.text, steer.images], ["Like this.", 1]);
  assert.equal(f.of("turn.ended").length, 1);
  assert.equal(f.of("turn.taken").flatMap((e) => e.ids).length, 1);
});

test("what waits here can be taken back and never reaches the engine; what the engine has cannot", { skip }, async (t) => {
  const f = await fixture(t, { flags: ["refuse-steer"] });
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { sleep: 700 }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  await f.runs.steer(f.id, "also check the cart");
  await f.until(() => f.of("turn.held").length, "it is held here");
  const [{ id }] = f.of("turn.steered");
  assert.deepEqual(f.of("turn.held").map((e) => e.id), [id]);
  await f.runs.takeBack(f.id, id);
  assert.deepEqual(f.of("turn.withdrawn").map((e) => e.id), [id]);
  await assert.rejects(async () => f.runs.takeBack(f.id, id), /already gone/);
  await f.until(ends(f, 1), "the end");
  assert.equal(f.of("turn.ended")[0]!.unheard, undefined);
  assert.deepEqual(f.of("turn.taken"), []);
  await f.go("And now?");
  assert.doesNotMatch(sent(f).join("\n"), /cart/);
  assert.doesNotMatch(handover(run(f).log)!, /cart/);
  assert.deepEqual(cutOff(run(f).log.filter((e: { type: string }) => e.type !== "turn.ended").slice(0, 4)), [f.of("user.message")[0]!.text]);
});

test("words the engine is taking cannot be taken back", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { sleep: 700 }] }));
  await f.until(() => f.of("message.delta").length, "the work");
  await f.runs.steer(f.id, "also check the cart");
  await f.until(() => f.notes("steer").length, "his words at fx");
  assert.deepEqual(f.of("turn.held"), []);
  await assert.rejects(async () => f.runs.takeBack(f.id, f.of("turn.steered")[0]!.id), /already gone/);
  await f.until(ends(f, 1), "the end");
});
