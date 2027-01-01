// Fleet's note beside a message, with a stand-in for its hook program. Real runs; only the engine and the hook are made up.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { askFleet, fleetDir, fleetHook } from "../src/fleet.ts";
import { fleetNote } from "../src/run/fleet-note.ts";
import { messageBlocks } from "../src/run/message.ts";
import type { Agent } from "../src/run/agent.ts";
import type { Shared } from "../src/run/shared.ts";
import type { SessionRec } from "../src/types.ts";
import { fixture, skip } from "./run-harness.ts";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-fleet-note-")));
const fleet = path.join(root, "fleet");
const hook = path.join(fleet, "fleet", "hooks.py");
const log = path.join(root, "calls.jsonl");
const before = { HOME: process.env.HOME, FLEET_IDE_FLEET_REPO: process.env.FLEET_IDE_FLEET_REPO };

// Says the project's note for a message that names it, and his words after a cut.
const STAND_IN = `import json, sys
event, asked = sys.argv[1], json.load(sys.stdin)
open(${JSON.stringify(log)}, "a").write(json.dumps({"argv": sys.argv[1:], "isolated": sys.flags.isolated, **asked}) + "\\n")
say = "HIS WORDS, newest last" if event == "cut" else "Project: p. Read its note first: ~/p.md" if "shop" in asked["prompt"] else ""
print(json.dumps({"say": say}))
`;

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const calls = (): any[] => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);
const NOTE = "Project: p. Read its note first: ~/p.md";

beforeEach(() => {
  fs.rmSync(log, { force: true });
  write(hook, STAND_IN);
  process.env.FLEET_IDE_FLEET_REPO = fleet;
});
after(() => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test("Fleet is found where its `fleet` command points; without one there is no hook", () => {
  delete process.env.FLEET_IDE_FLEET_REPO;
  const home = path.join(root, "home");
  process.env.HOME = home;
  try {
    assert.equal(fleetDir(), null);
    write(path.join(home, ".local", "bin", "fleet"), `#!/bin/sh\nexec python3 "${fleet}/harness.py" "$@"\n`);
    assert.equal(fleetHook(), hook);
    fs.rmSync(hook);
    assert.equal(fleetHook(), null, "an older Fleet has no hook program");
  } finally {
    process.env.HOME = before.HOME;
  }
});

test("every message he types is asked for once, and what Fleet says reaches the engine's prompt", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [{ sh: "cat value.js" }, { say: "Looked." }] });
  await f.go("the shop page is blank");
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { steered: true }] }));
  await f.until(() => f.of("message.delta").some((d) => d.text === "working"), "the engine at work");
  await f.runs.steer(f.id, "the shop sign too");
  await f.until(() => f.of("turn.ended").length === 3, "turn end");

  const asked = calls();
  assert.equal(asked.length, 4);
  assert.deepEqual(asked.map((c) => c.argv), Array(4).fill(["prompt", "--format", "opencode"]));
  assert.ok(asked.every((c) => c.isolated === 1 && c.sessionID === f.id && c.cwd === f.project && c.helper === false));
  assert.equal(asked[1].prompt, "the shop page is blank");
  assert.match(JSON.stringify(asked[1].did), /cat value\.js/, "what the agent did in the turn before");
  assert.equal(asked[1].got, "Looked.");
  assert.equal(asked[3].prompt, "the shop sign too");
  assert.ok(f.notes("prompt")[1].blocks.includes(NOTE));
  assert.ok(!f.notes("prompt")[0].blocks.includes(NOTE));
  assert.equal(f.notes("steer")[0].text, "the shop sign too\n\n" + NOTE);
});

test("after a summary or a handover the notes and his own words go in again", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go("open the shop");
  await f.go("and now?");
  const has = (n: number) => f.notes("prompt").at(n).blocks.join("\n");
  assert.doesNotMatch(has(-1), /HIS WORDS|Project: p/, "said once");
  await f.runs.compact(f.id);
  await f.go("go on");
  assert.ok(has(-1).includes(NOTE + "\n\nHIS WORDS"));
  await f.go("further");
  assert.doesNotMatch(has(-1), /HIS WORDS/, "once per summary");
  f.store.updateSession(f.id, { untold: true });
  await f.go("further still");
  assert.match(has(-1), /without you[^]*Project: p[^]*HIS WORDS/);
  assert.equal(has(-1).split(NOTE).length, 2, "and not twice");
  assert.ok(calls().some((c) => c.argv[0] === "cut" && c.sessionID === f.id));
});

test("without Fleet nothing is asked, added or logged", { skip }, async (t) => {
  fs.rmSync(hook);
  const f = await fixture(t);
  await f.go("open the shop");
  await f.runs.compact(f.id);
  await f.runs.prompt(f.id, f.script({ do: [{ say: "working" }, { steered: true }] }));
  await f.until(() => f.of("message.delta").some((d) => d.text === "working"), "the engine at work");
  await f.runs.steer(f.id, "the shop sign too");
  await f.until(() => f.of("turn.ended").length === 2, "turn end");
  assert.deepEqual(calls(), []);
  assert.equal(f.notes("steer")[0].text, "the shop sign too");
  assert.doesNotMatch(JSON.stringify(f.notes("prompt")), /Project: p|HIS WORDS/);
  assert.deepEqual(f.store.readEvents(f.id).filter((e) => e.type === "fleet.note"), []);
});

const events: { type: string; data: Record<string, unknown> }[] = [];
const shared = {
  store: { getProject: (id: string) => ({ path: path.join(root, id) }), getSession: () => ({}), getVaultPath: () => null },
  events: { eventsFor: () => events, emit: (_id: string, type: string, data: Record<string, unknown>) => void events.push({ type, data }) },
  learned: { textFor: () => [], forMessage: () => [], recordUse: () => {} },
} as unknown as Shared;
const rec = (over: Partial<SessionRec> = {}) => ({ id: "ses_1", projectId: "p1", ...over }) as SessionRec;
const practice = { rules: [], hide: [], memoryOf: "p2" };

test("a message a machine sends is marked as a helper's; a bare practice run is not asked about", async () => {
  await fleetNote(shared, rec({ practice }), "open the shop");
  assert.equal(fleetNote(shared, rec({ practice: { ...practice, bare: true } }), "open the shop"), null);
  assert.equal(fleetNote(shared, rec(), ""), null);
  assert.equal(calls().length, 1);
  assert.equal(calls()[0].helper, true);
  assert.equal(calls()[0].cwd, path.join(root, "p2"));
  assert.ok(!("did" in calls()[0]) && !("got" in calls()[0]));
});

test("a note whose message never got through goes with the next one", async () => {
  events.length = 0;
  events.push(
    { type: "user.message", data: { text: "open the shop" } },
    { type: "fleet.note", data: { text: NOTE } },
    { type: "turn.ended", data: { unheard: ["open the shop"] } },
    { type: "user.message", data: { text: "hello?" } },
  );
  const agent = { project: () => ({ path: root }), story: async () => null, typed: (m: string) => m } as unknown as Agent;
  const blocks = await messageBlocks(shared, agent, rec(), "hello?", [], ["open the shop"]);
  assert.ok(blocks.some((b) => b.text === NOTE));
});

test("a slow or broken hook holds nothing up", async () => {
  const ask = () => askFleet(hook, "prompt", { sessionID: "s", prompt: "shop" }, null);
  // The second keeps the output open in a child of its own, past the kill.
  for (const body of ["import time\ntime.sleep(8)\n", "import subprocess, time\nsubprocess.Popen(['sleep', '4'])\ntime.sleep(8)\n"]) {
    write(hook, body);
    const from = Date.now();
    assert.equal(await ask(), "");
    assert.ok(Date.now() - from < 3000, "capped, took " + (Date.now() - from));
  }
  for (const body of ["import sys\nsys.exit('broken')\n", "print('not json')\n", "print('{}')\n"]) {
    write(hook, body);
    assert.equal(await ask(), "");
  }
});
