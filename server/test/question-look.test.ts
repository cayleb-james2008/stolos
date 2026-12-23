// A question about code or a trace in the open project starts with a look at that project.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { messageBlocks } from "../src/run/message.ts";
import type { Agent } from "../src/run/agent.ts";
import type { Shared } from "../src/run/shared.ts";
import type { SessionRec } from "../src/types.ts";
import { asksAboutProject, instructions } from "../src/run/prompt.ts";

const TRACE_Q =
  'just saw this shit in the reasoning trace of one of my opencode agents... wtf "I need to figure out where I went wrong here. As far as I can see, I noted "/fleet" as a requirement and then never loaded the skill or launched a single agent, so I\'m loading it now."';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-question-look-")));
const home = path.join(root, "home");
const project = path.join(home, "Work", "fleet-clone");
const before = { HOME: process.env.HOME, FLEET_IDE_FLEET_REPO: process.env.FLEET_IDE_FLEET_REPO };
const shared = { learned: { textFor: () => [], forMessage: () => [], recordUse: () => {} } } as unknown as Shared;
const agent = () =>
  ({ project: () => ({ path: project }), story: () => null, typed: (m: string) => m, boxed: true, box: () => ({ reads: [] }) }) as unknown as Agent;
const rec = (over: Partial<SessionRec> = {}) => ({ id: "ses_1", projectId: "p1", ...over }) as unknown as SessionRec;

const texts = async (message: string, r = rec()) =>
  (await messageBlocks(shared, agent(), r, message, [], [])).filter((b) => b.type === "text").map((b) => b.text);

beforeEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  process.env.HOME = home;
  process.env.FLEET_IDE_FLEET_REPO = path.join(home, "no-fleet");
  fs.mkdirSync(project, { recursive: true });
});
after(() => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test("the instructions tell the agent to look in the open project before answering a question", () => {
  const text = instructions(true);
  const step = text.slice(text.indexOf("6. When the user asks a question"));
  assert.match(step, /look in that project first/i);
  assert.match(step, /not another copy of the project/i);
  assert.match(step, /name the files and rules you read/i);
  assert.match(step, /Say the project has no answer only after looking/i);
});

test("the /fleet reasoning-trace question gets a line beside it to look in the project first", async () => {
  assert.equal(asksAboutProject(TRACE_Q), true);
  const out = await texts(TRACE_Q);
  const look = out.find((t) => t?.includes("Before you answer, look in this run's open project"));
  assert.ok(look, "the look-first line is beside the question");
  assert.match(look ?? "", /name the files and rules you read/i);
  assert.match(look ?? "", /say that the project has no answer/i);
});

test("a change request gets no look-first line, and a practice run gets none", async () => {
  assert.equal(asksAboutProject("add a button to the header"), false);
  assert.equal(asksAboutProject("can you add a button?"), false);
  assert.equal(asksAboutProject("look at this trace from my agent"), true);
  assert.equal((await texts("add a button to the header")).join("\n").includes("look in this run's open project"), false);
  const practice = await texts(TRACE_Q, rec({ practice: { rules: [], hide: [], memoryOf: "p1" } as never }));
  assert.equal(practice.join("\n").includes("look in this run's open project"), false);
});
