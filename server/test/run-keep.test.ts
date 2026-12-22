// Behaviour he already had that must not be lost.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { which } from "../src/box.ts";
import { Snapshots } from "../src/snapshots.ts";
import { fixture, skip, goodEdit } from "./run-harness.ts";
import { removeProject } from "../src/run/projects.ts";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("pictures go to fx as image blocks and stay in his message", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, "look", [{ mimeType: "image/png", data: PNG, name: "dot.png" }]);
  await f.until(() => f.of("turn.ended").length, "end");
  assert.equal(f.notes("prompt")[0].images, 1);
  assert.equal(f.of("user.message")[0].images.length, 1);
  await assert.rejects(f.runs.prompt(f.id, "x".repeat(300 * 1024)), /too large/);
  assert.equal(f.of("user.message").length, 1);
});

test("a run is called by his first words, then by fx's title for it, until he renames it", { skip }, async (t) => {
  const f = await fixture(t);
  const title = () => f.store.getSession(f.id)!.title;
  const named = (name: string) => f.go({ do: [{ update: { sessionUpdate: "session_info_update", title: name } }] });
  await f.go("/tidy make the button blue");
  assert.equal(title(), "make the button blue");
  // With some model services fx only repeats how the request starts, and ours has more of it.
  for (const standIn of ["$tidy make the", "Make the button", "Untitled session", "…"]) await named(standIn);
  assert.equal(title(), "make the button blue");
  await named("Blue Button for the Shop");
  assert.equal(title(), "Blue Button for the Shop");
  assert.equal(f.of("session.updated").at(-1).session.title, "Blue Button for the Shop");
  await f.runs.rename(f.id, "Mine");
  await named("Something Else");
  assert.equal(title(), "Mine");
  assert.equal(f.store.getSession(f.id)!.turns, 7);
});

test("usage is shown, and an unknown engine update is named once", { skip }, async (t) => {
  const f = await fixture(t);
  const odd = { update: { sessionUpdate: "brand_new_thing" } };
  await f.go({ do: [odd, odd, { update: { sessionUpdate: "usage_update", used: 5, size: 10 } }] });
  assert.equal(f.of("notice").filter((n) => n.text.includes("brand_new_thing")).length, 1);
  assert.deepEqual(f.of("usage")[0], { used: 5, size: 10 });
});

test("a session fx no longer has starts fresh and says so", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("one");
  await f.runs.close(f.id);
  f.put(".fake-fx/lose-session", "");
  await f.go("two");
  assert.match(f.of("notice").map((n) => n.text).join(), /could not resume/);
});

test("a new run is told what earlier runs did, not its own history", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [goodEdit] });
  const next = await f.runs.create(f.projectId);
  await f.runs.prompt(next.session.id, "hello");
  await f.until(() => f.notes("session/new").length === 2, "second fx");
  const system = f.notes("session/new").at(-1).system as string;
  assert.match(system, /Proof: VERIFIED/);
  assert.match(system, /Edits: value\.js/);
  assert.ok(!system.includes(next.session.id) || !system.split("Earlier runs")[1]?.includes(next.session.id));
});

test("removing a run or a project drops its log and closes fx", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("one");
  assert.equal(await f.runs.remove(f.id), true);
  assert.ok(!f.store.getSession(f.id));
  assert.deepEqual(f.store.readEvents(f.id, 0), []);
  assert.equal(f.events.at(-1)!.type, "session.removed");
  const next = await f.runs.create(f.projectId);
  assert.equal(await removeProject(f.runs, f.projectId), true);
  assert.ok(!f.store.getSession(next.session.id));
});

test("a project folder that is gone or a broken vault fails in plain words", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.close(f.id);
  f.store.state.settings = { vaultPath: path.join(f.root, "no-such-vault") };
  await assert.rejects(f.runs.prompt(f.id, "hi"), /[Vv]ault/);
  assert.equal(f.store.getSession(f.id)!.status, "idle");
  f.store.state.settings = {};
  fs.renameSync(f.project, f.project + "-moved");
  await assert.rejects(f.runs.prompt(f.id, "hi"), { status: 409, message: /^The project folder is gone: / });
  fs.renameSync(f.project + "-moved", f.project);
});

test("a project folder that goes away during the work is named as the reason", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [goodEdit, { say: "half way" }, { sleep: 1500 }, { door: ["check", { command: "node --test" }] }] }));
  await f.until(() => f.of("message.delta").length, "half way");
  fs.renameSync(f.project, f.project + "-moved");
  await f.until(() => f.of("turn.ended").length, "end");
  fs.renameSync(f.project + "-moved", f.project);
  assert.equal(f.of("result")[0].word, "STOPPED");
  assert.match(f.of("result")[0].reason, /^The project folder is gone: .* Put it back/);
  assert.match(f.of("message.delta").at(-1).text, /It did not run. The project folder is gone/, "the agent is told too");
});

test("a full disk is named as the reason nothing could be checked", { skip }, async (t) => {
  const f = await fixture(t);
  t.mock.method(Snapshots.prototype, "take", () => Promise.reject(new Error("git add failed: error: file write error: No space left on device")));
  const { result } = await f.go("hello");
  assert.equal(result.word, "STOPPED");
  assert.equal(result.reason, "Stolos could not take a copy of the project's files: the disk is full.");
});

test("a finished tool card keeps only the end of a very long output, and it still counts", { skip }, async (t) => {
  const f = await fixture(t);
  const { result } = await f.go({ do: [goodEdit, { sh: "yes x | head -c 200000; node --test" }] });
  assert.equal(result.word, "VERIFIED");
  const output = f.of("tool.update").at(-1).tool.rawOutput.stdout;
  assert.ok(output.length < 70_000, String(output.length));
});

test("a git config planted from the box is taken away again", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [{ sh: "echo /tmp > .git/commondir; sleep 0.3" }] });
  assert.ok(!fs.existsSync(path.join(f.project, ".git", "commondir")) || f.read(".git/commondir") === ".\n");
});

test("a server started in the box can still be opened after the turn, and stays while he has it open", { skip: skip || (which("pesto") ? false : "no pesto") }, async (t) => {
  const f = await fixture(t, { idleMs: 1500 });
  const port = 20000 + (process.pid % 20000);
  const server = `setsid node -e "require('http').createServer((q,s)=>(q.url==='/end'?process.exit():s.end('ok'))).listen(${port},'localhost')" >/dev/null 2>&1 & until (echo > /dev/tcp/localhost/${port}) 2>/dev/null; do sleep 0.1; done`;
  const { result } = await f.go({ do: [goodEdit, { sh: server }] });
  assert.equal(result.word, "VERIFIED");
  assert.deepEqual(await f.runs.openPort(f.id, port), { port });
  const page = async (path = "/") => (await fetch("http://localhost:" + port + path, { headers: { connection: "close" } })).text();
  assert.equal(await page(), "ok");
  await new Promise((done) => setTimeout(done, 4000));
  assert.equal(await page(), "ok", "the box is still there after it had nothing to do");
  await page("/end").catch(() => {});
  const boxes = () => fs.readdirSync("/proc").filter((pid) => {
    try {
      return fs.readFileSync("/proc/" + pid + "/cmdline", "utf8").includes(f.id.slice(-12) + ".sock");
    } catch {
      return false;
    }
  });
  await f.until(() => !boxes().length, "the box to end");
});
