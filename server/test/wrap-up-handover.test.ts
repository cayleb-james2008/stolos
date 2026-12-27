// Compaction-proof structured handover and "wrap up" / "finish up" pinning & worktree merge tests.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { continuitySummary, handover } from "../src/run/handover.ts";
import { buildWrapUpLedger, executeWrapUp, hasWrapUpInLog, isWrapUpIntent, WRAP_UP_PIN } from "../src/run/wrap-up.ts";
import { createWorktree, removeWorktree } from "../src/run/worktrees.ts";
import type { FleetEvent } from "../src/types.ts";

const GIT_ENV = { PATH: process.env.PATH, HOME: os.homedir(), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

function scratchDir(t: { after: (fn: () => unknown) => void }, prefix: string): string {
  const base = path.join(os.homedir(), "Work", "scratch");
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("isWrapUpIntent and hasWrapUpInLog recognize wrap up / finish up without false positives", () => {
  assert.equal(isWrapUpIntent("okay please wrap up now"), true);
  assert.equal(isWrapUpIntent("Let's finish up and report what passed"), true);
  assert.equal(isWrapUpIntent("Wrap it up, ship what works"), true);
  assert.equal(isWrapUpIntent("Build the wrapper component"), false);
  assert.equal(isWrapUpIntent("Check if finish line renders"), false);

  const log: FleetEvent[] = [
    { seq: 1, at: 1, sessionId: "s", type: "user.message", data: { text: "Build feature X" } },
    { seq: 2, at: 2, sessionId: "s", type: "turn.steered", data: { text: "Actually finish up now" } },
  ];
  assert.equal(hasWrapUpInLog(log), true);
});

test("handover preserves Goal, Decisions, Modified Files, Open Checks, Worktree Refs and pins wrap-up across compaction", () => {
  let seq = 0;
  const ev = (type: string, data: Record<string, unknown>): FleetEvent => ({ seq: ++seq, at: seq * 100, sessionId: "s1", type, data });
  const events: FleetEvent[] = [
    ev("user.message", { text: "First old request that should get cut by length" }),
    ev("message.delta", { role: "agent", messageId: "m0", text: "a".repeat(8000) }),
    ev("worktree.ready", { path: "/home/u/Work/scratch/worktrees/demo-s1", branch: "stolos/s1", baseRef: "main" }),
    ev("noted", { text: "Keep every file at or under 300 lines." }),
    ev("check", { id: "c1", command: "npm test", state: "failed" }),
    ev("changes", { turnId: "t1", from: "a", to: "b", files: [{ path: "server/src/run/worktrees.ts" }] }),
    ...Array.from({ length: 12 }, (_, i) => [
      ev("user.message", { text: `Implement swarm worktree part ${i} carefully` }),
      ev("message.delta", { role: "agent", messageId: `m${i + 1}`, text: "z".repeat(2600) }),
    ]).flat(),
    ev("user.message", { text: "Please wrap up now" }),
  ];

  const summary = continuitySummary(events);
  assert.equal(summary.wrappedUp, true);
  assert.equal(summary.worktree?.branch, "stolos/s1");
  assert.ok(summary.decisions.includes("Keep every file at or under 300 lines."));
  assert.ok(summary.modifiedFiles.includes("server/src/run/worktrees.ts"));
  assert.ok(summary.openChecks.some((c) => c.includes("npm test (failed)")));

  const text = handover(events)!;
  assert.match(text, /\[Continuity\]/);
  assert.ok(text.includes(WRAP_UP_PIN), "wrap-up pin survives heavy compaction");
  assert.match(text, /Worktree: stolos\/s1/);
  assert.match(text, /Keep every file at or under 300 lines\./);
  assert.match(text, /Open checks: npm test \(failed\)/);
  assert.match(text, /earlier requests are left out/);
});

test("executeWrapUp merges proven worktree commits and preserves unproven worktrees with an honest ledger", (t) => {
  const root = scratchDir(t, "wrapup-");
  const repo = path.join(root, "repo");
  fs.mkdirSync(repo, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo, env: GIT_ENV });
  fs.writeFileSync(path.join(repo, "index.ts"), "export const v = 1;\n");
  execFileSync("git", ["add", "index.ts"], { cwd: repo, env: GIT_ENV });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=t@local", "commit", "-q", "-m", "init"], { cwd: repo, env: GIT_ENV });

  // Case 1: Proven work (passing check) -> merges cleanly & emits wrapup.done
  const wtOk = createWorktree(repo, "ses_ok", { rootDir: path.join(root, "wt") });
  fs.writeFileSync(path.join(wtOk.path, "index.ts"), "export const v = 2;\n");
  const emitted: Array<{ type: string; data: Record<string, unknown> }> = [];
  const resOk = executeWrapUp({
    project: repo,
    worktree: wtOk,
    files: [{ path: "index.ts", status: "changed", added: 1, removed: 1, binary: false, size: 20 }],
    checks: [{ command: "npm test", exit: 0 }],
    emit: (type, data) => emitted.push({ type, data }),
  });
  assert.equal(resOk.merged, true);
  assert.equal(fs.readFileSync(path.join(repo, "index.ts"), "utf8"), "export const v = 2;\n");
  assert.equal(emitted[0]?.type, "wrapup.done");
  assert.equal(emitted[0]?.data.merged, true);

  // Case 2: Unproven work (failing check) -> preserves worktree unmerged and names what failed
  const wtFail = createWorktree(repo, "ses_fail", { rootDir: path.join(root, "wt") });
  fs.writeFileSync(path.join(wtFail.path, "broken.ts"), "export const bad = true;\n");
  const resFail = executeWrapUp({
    project: repo,
    worktree: wtFail,
    files: [{ path: "broken.ts", status: "added", added: 1, removed: 0, binary: false, size: 25 }],
    checks: [{ command: "npm test", exit: 1 }],
  });
  assert.equal(resFail.merged, false);
  assert.equal(fs.existsSync(wtFail.path), true, "unproven worktree preserved");
  assert.ok(resFail.unproven.some((u) => u.includes("check failed")));
  assert.ok(buildWrapUpLedger({ files: [], checks: [] }).summary.includes("nothing verified yet"));
  removeWorktree(repo, wtFail, true);
});
