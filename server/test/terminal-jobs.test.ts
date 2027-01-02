// A command in his terminal: it is known while it runs, Ctrl+C ends it and nothing else, and the next one waits.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { boxStatus } from "../src/box.ts";
import { Shells } from "../src/run/shells.ts";

const skip = !boxStatus().ready;
const until = async (what: () => boolean, why: () => string) => {
  for (let i = 0; i < 200; i++) {
    if (what()) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  assert.fail(why());
};

async function terminal(t: { after: (fn: () => unknown) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-jobs-"));
  const project = path.join(dir, "project");
  fs.mkdirSync(project);
  const shells = new Shells(path.join(dir, "data"));
  t.after(() => {
    shells.dispose();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  await shells.open("run", project);
  const seen = { out: "", jobs: [] as { n: number; command: string; startedAt?: number }[] };
  shells.attach("run", { output: (chunk) => void (seen.out += chunk.data), exit: () => void (seen.out += "[gone]"), jobs: (jobs) => void (seen.jobs = jobs) });
  const out = (text: string) => until(() => seen.out.includes(text), () => "no " + text + " in: " + seen.out + JSON.stringify(seen.jobs));
  const idle = () => until(() => !seen.jobs.length, () => "still there: " + JSON.stringify(seen.jobs) + seen.out);
  return { shells, seen, out, idle };
}

test("a running command is said, the next one waits, and Ctrl+C ends only the running one", { skip }, async (t) => {
  const { shells, seen, out, idle } = await terminal(t);
  shells.run("run", "echo kept; (while true; do sleep 0.2; echo tick; done) &", 1);
  await out("tick");
  await idle();
  shells.run("run", "sleep 30; echo never", 2);
  shells.run("run", "echo after", 3);
  assert.deepEqual(seen.jobs.map((j) => [j.n, Boolean(j.startedAt)]), [[2, true], [3, false]]);
  await new Promise((done) => setTimeout(done, 300));
  assert.equal(seen.out.includes("after"), false);
  assert.equal(shells.interrupt("run", 2), true);
  await out("after");
  await idle();
  assert.equal(seen.out.includes("never"), false, "the rest of the line did not run");
  // The one he started with & goes on, and the shell is the same.
  const ticks = () => seen.out.split("tick").length;
  const before = ticks();
  await until(() => ticks() > before + 1, () => "the background one ended");
  assert.equal(seen.out.includes("[gone]"), false);
});

test("what runs behind may print at any moment: every line is known to be done, and nothing of that is seen", { skip }, async (t) => {
  const { shells, seen, out, idle } = await terminal(t);
  shells.run("run", "(while true; do echo tick; sleep 0.001; done) &", 1);
  await out("tick");
  for (let n = 2; n < 42; n++) shells.run("run", "true", n);
  shells.run("run", "echo after", 42);
  await out("after");
  await idle();
  assert.deepEqual([...new Set(seen.out.split("\n"))].sort(), ["", "after", "tick"]);
});

test("Ctrl+C ends a loop and a read, and what he did before stays", { skip }, async (t) => {
  const { shells, seen, out, idle } = await terminal(t);
  shells.run("run", "cd /usr && export WHO=him", 1);
  await idle();
  for (const [n, command] of [[2, "while true; do sleep 0.1; done"], [3, "read answer"]] as const) {
    shells.run("run", command, n);
    await new Promise((done) => setTimeout(done, 400));
    shells.interrupt("run", n);
    await idle();
  }
  shells.run("run", "echo $WHO in $PWD", 4);
  await out("him in /usr");
  // As in any shell: the next line can ask how the last one went, and what it declared is still there.
  shells.run("run", "false", 5);
  shells.run("run", "echo code=$?", 6);
  await out("code=1");
  shells.run("run", "declare KEPT=yes", 7);
  shells.run("run", "echo kept=$KEPT.", 8);
  await out("kept=yes.");
  assert.equal(seen.out.includes("[gone]"), false);
});

test("a waiting line can be dropped, or given to the program that asks", { skip }, async (t) => {
  const { shells, seen, out, idle } = await terminal(t);
  shells.run("run", "read -p 'Sure? ' answer; echo got $answer", 1);
  shells.run("run", "echo dropped", 2);
  shells.run("run", "yes please", 3);
  assert.equal(shells.interrupt("run", 2), true);
  assert.equal(shells.give("run", 3), true);
  await out("got yes please");
  await idle();
  assert.equal(seen.out.includes("dropped"), false);
});

test("a line with a mistake in it leaves the shell there", { skip }, async (t) => {
  const { shells, seen, out, idle } = await terminal(t);
  shells.run("run", "if then", 1);
  await idle();
  shells.run("run", "printf 'a\\036b'; echo ' still here'", 2);
  await out("still here");
  await idle();
  assert.equal(seen.out.includes("[gone]"), false);
});
