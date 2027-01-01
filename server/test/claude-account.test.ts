// His Claude plan in the list of connections: asked of Claude Code itself, never read from his sign-in.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { ClaudeAccount } from "../src/claude/account.ts";
import { FAKE_CLAUDE, useClaude } from "./claude-kit.ts";

function world(t: { after: (fn: () => unknown) => void }, env: Record<string, string | undefined> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-plan-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  useClaude(t, { STOLOS_CLAUDE: FAKE_CLAUDE, CLAUDE_CONFIG_DIR: root, FAKE_CLAUDE: undefined, ...env });
  return path.join(root, "data");
}

test("signed in: his models by their real names, and how much of the plan is used", async (t) => {
  const plan = await new ClaudeAccount(world(t)).plan();
  assert.equal(plan.state, "ready");
  assert.deepEqual(plan.models.map((m) => [m.id, m.name, m.efforts]), [["opus", "Opus 5.6", ["low", "medium", "high", "xhigh", "max"]], ["haiku", "Haiku 5.5", ["low", "high"]]]);
  assert.deepEqual(plan.usage, [{ label: "This week", percent: 67, resetsAt: "2026-12-28T06:00:00Z" }]);
  assert.equal(plan.note, undefined);
});

test("the list is there at once after a restart, even while Claude Code has trouble", async (t) => {
  const data = world(t);
  await new ClaudeAccount(data).plan();
  process.env.FAKE_CLAUDE = "broken";
  const next = new ClaudeAccount(data);
  assert.deepEqual((await next.plan()).models.map((m) => m.id), ["opus", "haiku"]);
  await new Promise((done) => setTimeout(done, 300));
  assert.equal((await next.plan()).state, "ready", "an old answer is worth more than none");
});

test("signed out, missing or broken: one sentence says what to do", async (t) => {
  const data = world(t, { FAKE_CLAUDE: "signed-out" });
  const out = await new ClaudeAccount(data).plan();
  assert.deepEqual([out.state, out.models.length, out.missing], ["signed-out", 0, undefined]);
  assert.match(out.note!, /^Claude is signed out\. Open a terminal, type claude, press Enter and sign in there\.$/);
  process.env.FAKE_CLAUDE = "broken";
  const broken = await new ClaudeAccount(data).plan();
  assert.equal(broken.state, "error");
  assert.match(broken.note!, /^Claude Code did not start: /);
  process.env.STOLOS_CLAUDE = "/nowhere/claude";
  const missing = await new ClaudeAccount(data).plan();
  assert.deepEqual([missing.state, missing.missing], ["signed-out", true]);
  assert.match(missing.note!, /^Claude Code is not on this computer/);
});

test("signed in with a key that is billed by use: that is not a plan, and it is never used", async (t) => {
  const plan = await new ClaudeAccount(world(t, { FAKE_CLAUDE: "paid-key" })).plan();
  assert.deepEqual([plan.state, plan.models.length], ["signed-out", 0]);
  assert.match(plan.note!, /billed by use/);
});

test("whoever has just signed in sees it at the next look", async (t) => {
  const account = new ClaudeAccount(world(t, { FAKE_CLAUDE: "signed-out" }));
  assert.equal((await account.plan()).state, "signed-out");
  delete process.env.FAKE_CLAUDE;
  assert.equal((await account.plan()).state, "ready");
});
