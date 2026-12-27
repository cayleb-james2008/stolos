// Fleet's skill note beside a message: it reaches the engine, a slow one is left out, practice gets none.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { messageBlocks } from "../src/run/message.ts";
import type { Agent } from "../src/run/agent.ts";
import type { Shared } from "../src/run/shared.ts";
import type { SessionRec } from "../src/types.ts";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-skill-note-")));
const home = path.join(root, "home");
const project = path.join(home, "Work", "shop");
const notes = path.join(home, "Work", "notes");
const fleet = path.join(root, "fleet");
const before = { HOME: process.env.HOME, FLEET_IDE_FLEET_REPO: process.env.FLEET_IDE_FLEET_REPO };
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const router = (body: string) => write(path.join(fleet, "scripts", "skill_router.py"), body);
const shared = { learned: { textFor: () => [], forMessage: () => [], recordUse: () => {} } } as unknown as Shared;
const agent = (boxed = false, reads: string[] = [notes]) =>
  ({ project: () => ({ path: project }), story: () => null, typed: (m: string) => m, boxed, box: () => ({ reads }) }) as unknown as Agent;
const rec = (over: Partial<SessionRec> = {}) => ({ id: "ses_1", projectId: "p1", ...over }) as unknown as SessionRec;

const text = async (message: string, a = agent(), r = rec()) =>
  (await messageBlocks(shared, a, r, message, [], [])).filter((b) => b.type === "text").map((b) => b.text).join("\n---\n");

beforeEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(fleet, { recursive: true, force: true });
  process.env.HOME = home;
  process.env.FLEET_IDE_FLEET_REPO = fleet;
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(notes, { recursive: true });
});
after(() => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test("Fleet's note on the skills that fit reaches the engine, with prompt, cwd and session id", async () => {
  const skill = path.join(home, ".agents", "skills", "pr", "SKILL.md");
  write(skill, "---\nname: pr\n---\n");
  const call = path.join(root, "call.json");
  router(
    `import json, sys\ndata = json.load(sys.stdin)\nopen(${JSON.stringify(call)}, "w").write(json.dumps(data))\n` +
      `print(json.dumps({"hookSpecificOutput": {"additionalContext": "SKILLS FOR THIS REQUEST:\\n- Pull request review: ${skill}"}}))\n`,
  );
  const out = await text("the pull request text reads like ai, rewrite it");
  assert.deepEqual(JSON.parse(fs.readFileSync(call, "utf8")), {
    prompt: "the pull request text reads like ai, rewrite it",
    cwd: project,
    session_id: "ses_1",
  });
  assert.match(out, /^SKILLS FOR THIS REQUEST:\n- Pull request review: .*pr\/SKILL\.md$/m);
});

test("a slow router, an error or no Fleet leaves the message without a note", async () => {
  const skill = path.join(home, ".agents", "skills", "pr", "SKILL.md");
  write(skill, "---\nname: pr\n---\n");
  const print = `print(json.dumps({"hookSpecificOutput": {"additionalContext": "SKILLS FOR THIS REQUEST:\\n- PR: ${skill}"}}))\n`;
  router("import time\ntime.sleep(2)\n" + print);
  const start = Date.now();
  const slow = await text("rewrite the pull request");
  assert.ok(Date.now() - start < 1500, "the message does not wait for a slow router");
  assert.doesNotMatch(slow, /SKILLS FOR THIS REQUEST/);
  router("import sys\nsys.exit('no catalog')\n");
  assert.doesNotMatch(await text("rewrite the pull request"), /SKILLS FOR THIS REQUEST/);
  router("print('not json')\n");
  assert.doesNotMatch(await text("rewrite the pull request"), /SKILLS FOR THIS REQUEST/);
  fs.rmSync(fleet, { recursive: true, force: true });
  assert.doesNotMatch(await text("rewrite the pull request"), /SKILLS FOR THIS REQUEST/);
});

test("a practice run gets no note, and the router is not asked", async () => {
  const call = path.join(root, "called");
  router(`open(${JSON.stringify(call)}, "w").write("x")\nprint('{}')\n`);
  await text("rewrite the pull request", agent(), rec({ practice: { rules: [], hide: [], memoryOf: "p1" } as never }));
  assert.equal(fs.existsSync(call), false);
});

test("a skill folder with a key, or one the box cannot show, is left out while mounted .skill-library stays visible", async () => {
  const ok = path.join(home, ".agents", "skills", "pr", "SKILL.md");
  const lib = path.join(home, ".skill-library", "packs", "visible", "SKILL.md");
  const keyed = path.join(home, "Work", "projects", "fleet", "skills", "leaky", "SKILL.md");
  const hidden = path.join(home, ".private-skills", "packs", "motion", "SKILL.md");
  for (const file of [ok, lib, keyed, hidden]) write(file, "---\nname: x\n---\n");
  write(path.join(path.dirname(keyed), ".env"), "KEY=1\n");
  const note = `SKILLS FOR THIS REQUEST:\n- Pull request review: ${ok}, ${lib}, ${keyed}, ${hidden}`;
  router(`import json\nprint(json.dumps({"hookSpecificOutput": {"additionalContext": ${JSON.stringify(note)}}}))\n`);
  const boxed = await text("rewrite the pull request", agent(true));
  assert.match(boxed, /pr\/SKILL\.md/);
  assert.match(boxed, /visible\/SKILL\.md/);
  assert.doesNotMatch(boxed, /leaky|motion/);
  const unboxed = await text("rewrite the pull request", agent(false));
  assert.match(unboxed, /motion\/SKILL\.md/);
  assert.doesNotMatch(unboxed, /leaky/);
});

test("a router that waits on skill updates still gives its note; the refresh runs apart", async () => {
  const skill = path.join(home, ".agents", "skills", "pr", "SKILL.md");
  write(skill, "---\nname: pr\n---\n");
  const calls = path.join(root, "calls.jsonl");
  router(
    "import json, os, sys, time\n" +
      `open(${JSON.stringify(calls)}, "a").write(json.dumps({"refresh": os.environ.get("HARNESS_SKILL_REFRESH")}) + "\\n")\n` +
      "if os.environ.get('HARNESS_SKILL_REFRESH') != '0': time.sleep(3)\n" +
      `print(json.dumps({"hookSpecificOutput": {"additionalContext": "SKILLS FOR THIS REQUEST:\\n- PR: ${skill}"}}))\n`,
  );
  const start = Date.now();
  const out = await text("rewrite the pull request");
  assert.ok(Date.now() - start < 1500, "the note does not wait for the refresh");
  assert.match(out, /SKILLS FOR THIS REQUEST:\n- PR: .*pr\/SKILL\.md/m);
  const deadline = Date.now() + 3000;
  let rows: Array<{ refresh: string | null }> = [];
  while (Date.now() < deadline) {
    if (fs.existsSync(calls)) {
      rows = fs.readFileSync(calls, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
      if (rows.some((r) => r.refresh !== "0")) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(rows.some((r) => r.refresh === "0"), "the note call skipped the refresh wait");
  assert.ok(rows.some((r) => r.refresh !== "0"), "a separate refresh call ran");
});
