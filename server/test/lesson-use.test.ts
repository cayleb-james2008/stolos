// Lessons rise and fade by use, drop themselves when they hurt, and wait for a new model before counting again.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Learned, type Rule } from "../src/practice/learned.ts";
import { START_WEIGHT, verdict } from "../src/practice/odds.ts";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

function make(t: { after: (fn: () => unknown) => void }): { learned: Learned; dir: string } {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "learned-use-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { learned: new Learned(dir), dir };
}

const rule = (id: string, over: Partial<Rule> = {}): Rule => ({
  id, text: "Rule " + id, projectId: "p",
  from: { projectId: "p", sessionId: "s", title: "t", asked: "a", said: "s" },
  right: { with: [2, 2], without: [0, 2] }, at: NOW - DAY, model: "m1", weight: START_WEIGHT, usedAt: NOW,
  ...over,
});

test("a lesson used on right jobs stays fresh up to its start weight, and fades out when it is not used", (t) => {
  const { learned, dir } = make(t);
  // One that lost weight before is brought back up, but a plain right job does not prove it helped.
  learned.add(rule("r1", { weight: 1 }));
  assert.deepEqual(learned.forMessage("p", { connection: "opencode-go", model: "m1" }, NOW).map((x) => x.id), ["r1"]);
  learned.recordUse("ses", ["r1"], NOW);
  learned.result("ses", true, NOW);
  assert.equal(learned.find("r1")?.weight, 2);
  assert.equal(learned.find("r1")?.usedAt, NOW);
  for (let i = 1; i < 5; i++) {
    learned.recordUse("ses", ["r1"], NOW + i);
    learned.result("ses", true, NOW + i);
  }
  assert.equal(learned.find("r1")?.weight, START_WEIGHT, "right jobs alone do not lift it above its start weight");
  // Unused for long enough, it fades out of the agent's messages with a reason, and stays findable.
  const later = NOW + 120 * DAY;
  assert.deepEqual(learned.rules(later), []);
  const gone = learned.retired();
  assert.equal(gone[0]?.id, "r1");
  assert.equal(gone[0]?.how, "faded");
  assert.match(gone[0]!.reason, /Not used and not helping for \d+ days\./);
  assert.deepEqual(learned.textFor("p", undefined, later), []);
  // The file still holds it for the Memory tab.
  const again = new Learned(dir);
  assert.equal(again.retired()[0]?.text, "Rule r1");
});

test("a lesson rises above the rest when it keeps helping, and falls when it does not", (t) => {
  const { learned } = make(t);
  learned.add(rule("r1"));
  learned.add(rule("r2", { at: NOW }));
  // r2 is newer, so it starts first.
  assert.deepEqual(learned.textFor("p", undefined, NOW), ["Rule r2", "Rule r1"]);
  // A job where it proved it helped lifts it above the rest.
  learned.rise("r1", NOW);
  assert.deepEqual(learned.textFor("p", undefined, NOW), ["Rule r1", "Rule r2"]);
  // Uses that do not help take it down; when it has none left it fades with a reason.
  for (let i = 1; i <= 3; i++) learned.fall("r1", NOW + i);
  assert.equal(learned.find("r1")?.weight, 1);
  learned.fall("r1", NOW + 4);
  assert.equal(learned.find("r1"), undefined);
  const gone = learned.retired()[0]!;
  assert.equal(gone.how, "faded");
  assert.equal(gone.reason, "It stopped helping when it was used.");
  assert.deepEqual(learned.textFor("p", undefined, NOW + 4), ["Rule r2"]);
});

test("a hurt job is told apart from a job that helps or changes nothing", () => {
  assert.equal(verdict({ with: [2, 2], without: [0, 2] }), "helps");
  assert.equal(verdict({ with: [0, 2], without: [2, 2] }), "hurts");
  assert.equal(verdict({ with: [1, 2], without: [1, 2] }), "none");
  assert.equal(verdict({ with: [0, 2], without: [1, 2] }), "hurts", "never right with it and sometimes right without it is harm");
  assert.equal(verdict({ with: [0, 2], without: [0, 2] }), "none", "not right either way is no proof of harm");
});

test("a lesson dropped for hurting keeps its reason next to where it was listed", (t) => {
  const { learned } = make(t);
  learned.add(rule("r1"));
  learned.retire("r1", "dropped", "Used on a job that then went wrong: tried again, the job was right without it and wrong with it.", NOW);
  assert.deepEqual(learned.rules(NOW), []);
  const gone = learned.retired()[0]!;
  assert.equal(gone.text, "Rule r1");
  assert.equal(gone.how, "dropped");
  assert.match(gone.reason, /right without it and wrong with it/);
  assert.equal(learned.find("r1"), undefined);
});

test("a lesson keeps its scores apart when the model changes and names the model it came from", (t) => {
  const { learned } = make(t);
  learned.add(rule("r1", { model: "m1", connection: "opencode-go", right: { with: [2, 2], without: [0, 2] } }));
  // The same id on another service is another model: it waits instead of counting.
  assert.deepEqual(learned.forMessage("p", { connection: "openrouter", model: "m1" }, NOW), []);
  assert.equal(learned.find("r1")?.staleFor?.connection, "openrouter");
  // Tried again on m2: the score is m2's measurement, never the old one added to it.
  learned.reproved("r1", { connection: "opencode-go", model: "m2" }, NOW + 1, { with: [1, 2], without: [1, 2] });
  const retested = learned.find("r1")!;
  assert.deepEqual([retested.model, retested.connection], ["m2", "opencode-go"]);
  assert.deepEqual(retested.right, { with: [1, 2], without: [1, 2] });
  // Merged with the same lesson from m3: the record names m3 and shows only m3's score.
  learned.add(rule("r2", { text: "Rule r1", model: "m3", connection: "openrouter", right: { with: [2, 2], without: [0, 2] } }));
  const merged = learned.find("r1")!;
  assert.deepEqual([merged.model, merged.connection], ["m3", "openrouter"]);
  assert.deepEqual(merged.right, { with: [2, 2], without: [0, 2] });
  // A retired lesson still names the model it came from.
  learned.retire("r1", "dropped", "Tried again on m4: it no longer helped.", NOW + 2);
  const gone = learned.retired()[0]!;
  assert.deepEqual([gone.model, gone.connection], ["m3", "openrouter"]);
});

test("a model change stops a lesson counting until it is tried again on the new model", (t) => {
  const { learned } = make(t);
  learned.add(rule("r1", { model: "m1" }));
  assert.deepEqual(learned.forMessage("p", { connection: "opencode-go", model: "m1" }, NOW).map((r) => r.id), ["r1"]);
  // Another model: it is not sent, nor picked, and says why it waits.
  assert.deepEqual(learned.forMessage("p", { connection: "opencode-go", model: "m2" }, NOW), []);
  assert.deepEqual(learned.find("r1")?.staleFor, { model: "m2", connection: "opencode-go" });
  assert.deepEqual(learned.textFor("p", undefined, NOW), []);
  // Tried again on a real job under the new model and still helping: trusted there, and stronger.
  learned.reproved("r1", { connection: "opencode-go", model: "m2" }, NOW + 1);
  const after = learned.find("r1")!;
  assert.equal(after.model, "m2");
  assert.equal(after.staleFor, undefined);
  assert.equal(after.weight, START_WEIGHT + 1);
  assert.deepEqual(learned.textFor("p", undefined, NOW + 1), ["Rule r1"]);
});
