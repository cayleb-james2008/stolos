// What a practice run may reach and what it is told.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path, { join } from "node:path";
import { skip } from "./run-harness.ts";
import { corrected, ruleNamed } from "./practice-kit.ts";
import { boot, request } from "./server-kit.ts";
import { git, home, make, put, run, serve } from "./box-kit.ts";
import { checkouts } from "../src/practice/worktrees.ts";
import { rehearse, withCopy } from "../src/practice/rehearse.ts";
import { limitFor, modelFor } from "../src/practice/practice.ts";

const reach = "curl -s -m 3 http://127.0.0.1:4199/; echo; curl -sS -m 3 -o /dev/null http://192.0.2.1/ 2>&1; echo; cat /proc/net/route";

test("an offline box reaches the model listener and no outside address", { skip }, async (t) => {
  const port = await serve(t, "LISTENER");
  const spec = { ...(await make("offline")), hostPort: { inside: 4199, outside: port } };
  const offline = await run({ ...spec, offline: true }, reach);
  assert.match(offline.out, /LISTENER/);
  assert.match(offline.out, /Couldn't connect|Failed to connect|unreachable/i);
  assert.doesNotMatch(offline.out, /^\S+\t00000000\t/m, "no default route");
  // Without the setting the same box has a way out, when this computer has one.
  if (/^\S+\t00000000\t/m.test(fs.readFileSync("/proc/net/route", "utf8"))) {
    assert.match((await run(spec, "cat /proc/net/route")).out, /^\S+\t00000000\t/m);
  }
});

test("a low box runs all of itself at low priority", { skip }, async () => {
  const spec = await make("low");
  assert.equal((await run({ ...spec, low: true }, "nice")).out.trim(), String(Math.min(os.getPriority() + 10, 19)));
});

test("a folder to hide looks empty and takes no writes", { skip }, async () => {
  const spec = await make("hiding");
  const real = join(path.dirname(spec.project), "real-one");
  put(join(real, "answer.js"), "ANSWER");
  const ran = await run({ ...spec, reads: [real], hide: [real] }, "ls " + real + "; cat " + real + "/answer.js; echo x > " + real + "/new || echo refused");
  assert.doesNotMatch(ran.out, /ANSWER\n|^answer\.js$/m);
  assert.match(ran.out, /refused/);
  assert.ok(!fs.existsSync(join(real, "new")));
});

test("a box with sessions of its own neither reads his nor leaves any", { skip }, async () => {
  const spec = { ...(await make("sessions")), engine: true };
  put(join(home, ".fx/sessions/earlier/log"), "THE-CORRECTED-WORK");
  put(join(home, ".fx/session-files/earlier"), "THE-CORRECTED-WORK");
  const script = "cat ~/.fx/sessions/earlier/log ~/.fx/session-files/earlier; echo new > ~/.fx/sessions/mine && echo new > ~/.fx/session-files/mine && echo wrote";
  const own = await run({ ...spec, ownSessions: true }, script);
  assert.doesNotMatch(own.out, /THE-CORRECTED-WORK/);
  assert.match(own.out, /wrote/);
  assert.ok(!fs.existsSync(join(home, ".fx/sessions/mine")) && !fs.existsSync(join(home, ".fx/session-files/mine")));
  const usual = await run(spec, script);
  assert.match(usual.out, /THE-CORRECTED-WORK/);
  assert.ok(fs.existsSync(join(home, ".fx/sessions/mine")));
});

test("the other checkouts of a project are hidden with it", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "trees-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const main = path.join(root, "main");
  fs.mkdirSync(main);
  git(main, "init", "-q");
  git(main, "commit", "-q", "--allow-empty", "-m", "one");
  git(main, "worktree", "add", "-q", "--detach", path.join(root, "wt"));
  const expected = [main, path.join(root, "wt")].sort();
  assert.deepEqual(checkouts(main).sort(), expected);
  assert.deepEqual(checkouts(path.join(root, "wt")).sort(), expected, "from a worktree the main checkout too");
  const plain = path.join(root, "plain");
  fs.mkdirSync(plain);
  assert.deepEqual(checkouts(plain), [plain]);
});

test("in a practice run asks are answered at once, only the given rules are told, and no fx session stays", { skip, timeout: 120_000 }, async (t) => {
  const f = await corrected(t);
  f.runs.learned.add(ruleNamed("rule_kept", f.projectId));
  const sessions = path.join(f.home, ".fx", "sessions");
  fs.writeFileSync(path.join(sessions, "earlier"), "x");
  // An ignored file the run deletes: Stolos keeps a private copy of it, which must go with the practice copy.
  f.put(".fake-fx/data.txt", "kept");
  const attics = () => fs.readdirSync(path.join(f.data, "shadow")).filter((name) => name.endsWith(".attic"));
  f.behave([{ match: "ask away", do: [
    { sh: "rm .fake-fx/data.txt" },
    { door: ["ask_him", { question: "Which one?", choices: [{ title: "A" }, { title: "B" }] }], into: "answers.txt" },
    { door: ["run_outside", { command: "true", why: "to see" }], into: "answers.txt" },
    { door: ["note", { text: "written by practice" }], into: "answers.txt" },
    { blocks: "told.txt" },
    { session: "made" },
  ] }]);
  const tree = (await f.runs.snapshots.take(f.project)).tree;
  const signal = AbortSignal.timeout(60_000);
  await withCopy(f.runs, { projectId: f.projectId, path: f.project }, tree, signal, async (copy) => {
    const ran = await rehearse(f.runs, copy, { message: "ask away", rules: ["ONLY THIS RULE"], model: { connection: "opencode-go", model: "m" }, signal });
    const read = (file: string) => fs.readFileSync(path.join(copy.dir, file), "utf8");
    assert.equal(read("answers.txt"), "The user is not here. Decide yourself and say what you chose.\nNot possible here. Go on without it.\nNot saved: this project has no note in the user's vault yet. Say it in your reply instead.\n");
    assert.ok(!ran.events.some((e) => e.type === "ask"));
    assert.match(read("told.txt"), /ask away[\s\S]*- ONLY THIS RULE/);
    assert.doesNotMatch(read("told.txt"), /A KEPT RULE/);
    assert.equal(read("seen.txt"), "\n", "none of his sessions is there to read");
    assert.equal(attics().length, 1);
  });
  assert.deepEqual(fs.readdirSync(sessions), ["earlier"]);
  assert.deepEqual(attics(), []);
});

test("a run may take four times as long as the first did, within bounds, on a connection of ours", () => {
  assert.deepEqual([limitFor(10), limitFor(600), limitFor(9000)], [600_000, 2_400_000, 3_600_000]);
  const rec = { id: "s", projectId: "p", fxSessionId: null, title: "t", createdAt: 1, updatedAt: 1, status: "idle" as const, turns: 2, model: "m" };
  assert.equal(modelFor({ ...rec, connection: "chatgpt" }), null);
  assert.equal(modelFor({ ...rec, connection: "openrouter", model: "a/paid" }), null);
  assert.equal(modelFor({ ...rec, connection: "openrouter", model: "a/b:free" })?.model, "a/b:free");
});

test("the routes list, make general, forget and switch off; a hidden run is not served", async (t) => {
  const app = await boot();
  t.after(async () => {
    app.server.close();
    await app.runs.dispose();
    fs.rmSync(app.dir, { recursive: true, force: true });
  });
  app.runs.learned.add(ruleNamed("rule_a", "p"));
  const post = (url: string, body: unknown = {}) => request(app.port, "POST", url, { headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const listed = async () => JSON.parse((await request(app.port, "GET", "/api/learned")).text);
  assert.deepEqual(await listed(), { rules: [ruleNamed("rule_a", "p")], retired: [], practising: null, today: { sessions: 0, tokens: 0 }, last: null });
  assert.equal((await post("/api/learned/rule_a/everywhere")).status, 200);
  assert.equal((await listed()).rules[0].projectId, null);
  assert.equal((await post("/api/learned/rule_a/forget")).status, 200);
  assert.equal((await post("/api/learned/rule_a/forget")).status, 404);
  assert.equal(JSON.parse((await post("/api/settings", { practice: false })).text).settings.practice, false);
  assert.equal((await post("/api/settings", {})).status, 400);
  app.store.addSession({ id: "ses_h", projectId: "p", fxSessionId: null, title: "Practice", createdAt: 1, updatedAt: 1, status: "idle", turns: 0, hidden: true });
  assert.equal((await request(app.port, "GET", "/api/sessions/ses_h")).status, 404);
});
