// Regression tests (Part 1: Tests 1-5) for Cold Stranger findings: oss_scout, worktrees, wrap-up, /compact, helpers.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runOssScout, vetLocalTarget } from "../src/intake/oss-scout.ts";
import { familyOf } from "../src/run/routing.ts";
import { sessionWrapUpHistory } from "../src/run/run-host.ts";
import { executeWrapUp } from "../src/run/wrap-up.ts";
import { createWorktree, removeWorktree } from "../src/run/worktrees.ts";
import { fixture, skip } from "./run-harness.ts";

const GIT_ENV = { PATH: process.env.PATH, HOME: os.homedir(), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

test("1. oss_scout strictly confines vetLocalTarget inside projectRoot and blocks outside dirs, symlinks, and .ssh", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-oss-sec-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const proj = path.join(root, "workspace");
  const outside = path.join(root, "outside-secret");
  const fakeSsh = path.join(proj, ".ssh");
  const validSub = path.join(proj, "vendor", "mit-lib");
  for (const d of [proj, outside, fakeSsh, validSub]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(outside, "README.md"), "CANARY_OUTSIDE_SECRET_999\n");
  fs.writeFileSync(path.join(fakeSsh, "README.md"), "CANARY_SSH_DUMMY_999\n");
  fs.writeFileSync(path.join(validSub, "package.json"), JSON.stringify({ license: "MIT" }));
  fs.symlinkSync(outside, path.join(proj, "link-out"));

  const outRes = JSON.parse(await runOssScout({ action: "vet", target: outside }, { projectRoot: proj }));
  assert.equal(outRes.safe, false);
  assert.equal(outRes.preview, undefined);
  assert.doesNotMatch(JSON.stringify(outRes), /CANARY_OUTSIDE_SECRET_999/);

  const symRes = JSON.parse(await runOssScout({ action: "vet", target: path.join(proj, "link-out") }, { projectRoot: proj }));
  assert.equal(symRes.safe, false);
  assert.doesNotMatch(JSON.stringify(symRes), /CANARY_OUTSIDE_SECRET_999/);

  const sshRes = await vetLocalTarget(fakeSsh, { projectRoot: proj });
  assert.equal(sshRes.safe, false);
  assert.equal(sshRes.preview, undefined);
  assert.doesNotMatch(JSON.stringify(sshRes), /CANARY_SSH_DUMMY_999/);

  const okRes = await vetLocalTarget(validSub, { projectRoot: proj, exec: async () => ({ ok: false, out: "", err: "" }) });
  assert.equal(okRes.permissive, true);
  assert.equal(okRes.safe, true);

  // Round-2 security: nested secrets & escaping symlinks inside a valid subdir must NEVER leak.
  const nestedSsh = path.join(validSub, "nested", ".ssh");
  const keyDir = path.join(validSub, "kalshi-keys");
  const legitSub = path.join(proj, "legit-sub");
  for (const d of [nestedSsh, keyDir, legitSub]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(nestedSsh, "config"), "NESTED_SSH_CONFIG_CANARY_101\n");
  fs.writeFileSync(path.join(keyDir, "prod.txt"), "KEYFOLDER_CANARY_888\n");
  fs.writeFileSync(path.join(validSub, "token.txt"), "TOKEN_TXT_CANARY_555\n");
  fs.writeFileSync(path.join(validSub, "key.json"), '{"k":"KEY_JSON_CANARY_777"}\n');
  fs.writeFileSync(path.join(validSub, "auth.json"), '{"a":"AUTH_JSON_SECRET_CANARY_999"}\n');
  fs.writeFileSync(path.join(validSub, "wallet.json"), '{"w":"WALLET_CANARY_333"}\n');
  fs.writeFileSync(path.join(validSub, "index.ts"), "export const ok = 1;\n");
  fs.writeFileSync(path.join(outside, "canary-pkg.json"), JSON.stringify({ license: "OUTSIDE_LEAK_CANARY_PKG_777" }));
  fs.symlinkSync(path.join(outside, "canary-pkg.json"), path.join(legitSub, "package.json"));

  const nestedText = await runOssScout({ action: "vet", target: "vendor/mit-lib" }, { projectRoot: proj });
  for (const canary of [
    "NESTED_SSH_CONFIG_CANARY_101", "KEYFOLDER_CANARY_888", "TOKEN_TXT_CANARY_555",
    "KEY_JSON_CANARY_777", "AUTH_JSON_SECRET_CANARY_999", "WALLET_CANARY_333",
  ]) {
    assert.equal(nestedText.includes(canary), false, `leaked canary ${canary}`);
  }
  assert.match(nestedText, /export const ok = 1/, "safe code still visible in confined preview");

  const symPkgText = await runOssScout({ action: "vet", target: "legit-sub" }, { projectRoot: proj });
  const symPkg = JSON.parse(symPkgText);
  assert.equal(symPkg.safe, false);
  assert.equal(symPkg.license, null);
  assert.equal(symPkgText.includes("OUTSIDE_LEAK_CANARY_PKG_777"), false, "symlinked package.json must never leak");
});

test("2. Concurrent sessions isolate Session 2 edits strictly inside its worktree, never mutating main repo", { skip }, async (t) => {
  const f = await fixture(t);
  const wtRoot = path.join(f.root, "wts");
  fs.mkdirSync(wtRoot, { recursive: true });
  const prevWtRoot = process.env.STOLOS_WORKTREE_ROOT;
  process.env.STOLOS_WORKTREE_ROOT = wtRoot;
  let s2Id = "";
  t.after(() => {
    if (prevWtRoot === undefined) delete process.env.STOLOS_WORKTREE_ROOT;
    else process.env.STOLOS_WORKTREE_ROOT = prevWtRoot;
    const wt = s2Id ? f.store.getSession(s2Id)?.worktree : undefined;
    if (wt) removeWorktree(f.project, wt, true);
  });

  // Ensure main repo has a real commit so git worktree isolation activates.
  execFileSync("git", ["add", "-A"], { cwd: f.project, env: GIT_ENV });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=t@local", "commit", "-qm", "base"], { cwd: f.project, env: GIT_ENV });

  // Session 1 holds main repo open on an ask card.
  const s1Turn = f.go({ do: [{ door: ["ask_him", { question: "Hold main repo?" }] }] });
  const askCard = await f.until(() => f.of("ask").find((a) => a.kind === "question"), "session 1 ask card");

  // Session 2 runs concurrently on the same project and writes from_s2.txt.
  const s2 = await f.runs.create(f.projectId);
  s2Id = s2.session.id;
  await f.runs.prompt(s2Id, f.script({ do: [{ write: ["from_s2.txt", "only-in-worktree\n"] }] }));
  await f.until(() => f.events.some((e) => e.sessionId === s2Id && e.type === "turn.ended"), "session 2 turn end");

  const s2Rec = f.store.getSession(s2Id)!;
  assert.ok(s2Rec.worktree?.path, "session 2 got an isolated worktree");
  assert.equal(fs.existsSync(path.join(f.project, "from_s2.txt")), false, "main repo MUST stay untouched");
  assert.equal(fs.readFileSync(path.join(s2Rec.worktree.path, "from_s2.txt"), "utf8"), "only-in-worktree\n");

  // Release session 1 cleanly.
  f.runs.answer(f.id, askCard.id, "reply", "done");
  await s1Turn;
});

test("3 & 4. Wrap-up suppresses checks/splits, Turn-2 wrap-up merges Turn-1 proof, and /compact keeps [Continuity] + WRAP-UP PINNED", { skip }, async (t) => {
  const f = await fixture(t);
  await f.go({ do: [{ write: ["a.js", "export const a = 1;\n"] }, { sh: "node --test" }] });
  // Mid-turn wrap up on a REAL file edit must NOT trigger a new stolos check.
  const checksBefore = f.of("check").length;
  const endedBefore = f.of("turn.ended").length;
  await f.runs.prompt(f.id, f.script({ do: [{ write: ["b.js", "export const b = 2;\n"] }, { say: "wrote b" }, { sleep: 400 }] }));
  await f.until(() => f.of("message.delta").some((m) => String(m.text ?? "").includes("wrote b")), "wrote b");
  await f.runs.steer(f.id, "please wrap up now");
  await f.until(() => f.of("turn.ended").length > endedBefore, "wrap-up turn end");
  assert.equal(fs.existsSync(path.join(f.project, "b.js")), true, "real edit b.js must have been written");
  const newStolosChecks = f.of("check").slice(checksBefore).filter((c) => c.by === "stolos");
  assert.equal(newStolosChecks.length, 0, "wrap-up must never start a new stolos check");
  assert.ok(f.of("wrapup.done").length >= 1);

  // Compact the session, then send a 3-item follow-up list: must preserve [Continuity] + WRAP-UP PINNED and suppress splitRequest.
  await f.runs.compact(f.id);
  const promptsBefore = f.notes("prompt").length;
  await f.go("1. Build the first module feature.\n2. Build the second module feature.\n3. Build the third module feature.");
  const sent = f.notes("prompt").slice(promptsBefore)[0].blocks.join("\n");
  assert.match(sent, /\[Continuity\]/, "compact must inject [Continuity]");
  assert.match(sent, /WRAP-UP PINNED/, "compact must preserve WRAP-UP PINNED");
  assert.doesNotMatch(sent, /Split them across builder helpers now/, "follow-up after wrap-up must not spawn helper splits");

  // Turn-2 wrap-up after Turn-1 VERIFIED check sees Turn-1 proof via sessionWrapUpHistory & merges worktree cleanly.
  const wtRoot = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-wt-wrap-"));
  t.after(() => fs.rmSync(wtRoot, { recursive: true, force: true }));
  const repo = path.join(wtRoot, "repo");
  fs.mkdirSync(repo, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo, env: GIT_ENV });
  fs.writeFileSync(path.join(repo, "README.md"), "# base\n");
  execFileSync("git", ["add", "README.md"], { cwd: repo, env: GIT_ENV });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=t@local", "commit", "-qm", "init"], { cwd: repo, env: GIT_ENV });
  const wt = createWorktree(repo, "ses_turn2_wrap", { rootDir: path.join(wtRoot, "wts") });
  fs.writeFileSync(path.join(wt.path, "proven.txt"), "ok\n");
  const hist = sessionWrapUpHistory(
    [
      { seq: 1, at: 1, type: "check", data: { turnId: "t1", when: "after", command: "npm test", state: "passed", exit: 0, to: "tree1" } },
      { seq: 2, at: 2, type: "changes", data: { turnId: "t1", to: "tree1", files: [{ path: "proven.txt", status: "added", added: 1, removed: 0, binary: false, size: 3 }] } },
    ],
    [],
    [],
  );
  const ledger = executeWrapUp({ project: repo, worktree: wt, files: hist.files, checks: hist.checks });
  assert.equal(ledger.merged, true, "Turn-2 wrap-up merges Turn-1 verified worktree");
  assert.equal(fs.readFileSync(path.join(repo, "proven.txt"), "utf8"), "ok\n");

  // Round-2 data safety (a): Turn-1 FAILED with baseline when:"before" pass must NEVER auto-merge broken worktree.
  const wtFail = createWorktree(repo, "ses_turn2_fail", { rootDir: path.join(wtRoot, "wts") });
  fs.writeFileSync(path.join(wtFail.path, "broken.txt"), "bad\n");
  const failHist = sessionWrapUpHistory(
    [
      { seq: 1, at: 1, type: "check", data: { turnId: "t1", when: "after", command: "npm test", state: "failed", exit: 1, to: "tree_bad" } },
      { seq: 2, at: 2, type: "check", data: { turnId: "t1", when: "before", command: "npm test", state: "passed", exit: 0 } },
      { seq: 3, at: 3, type: "changes", data: { turnId: "t1", to: "tree_bad", files: [{ path: "broken.txt", status: "added", added: 1, removed: 0, binary: false, size: 4 }] } },
    ],
    [],
    [],
  );
  const failLedger = executeWrapUp({ project: repo, worktree: wtFail, files: failHist.files, checks: failHist.checks });
  assert.equal(failLedger.merged, false, "baseline when:'before' pass must NEVER overwrite 'after' failure");
  assert.equal(fs.existsSync(path.join(repo, "broken.txt")), false, "broken worktree must NOT merge into main");
  removeWorktree(repo, wtFail, true);

  // Round-2 data safety (b): Turn-1 VERIFIED + Turn-2 unchecked broken edit must NEVER merge via stale Turn-1 pass.
  const wtStale = createWorktree(repo, "ses_turn2_stale", { rootDir: path.join(wtRoot, "wts") });
  fs.writeFileSync(path.join(wtStale.path, "unchecked.txt"), "bad2\n");
  const staleTurn2 = sessionWrapUpHistory(
    [
      { seq: 1, at: 1, type: "check", data: { turnId: "t1", when: "after", command: "npm test", state: "passed", exit: 0, to: "tree1" } },
      { seq: 2, at: 2, type: "changes", data: { turnId: "t1", to: "tree1", files: [{ path: "proven.txt", status: "added", added: 1, removed: 0, binary: false, size: 3 }] } },
    ],
    [{ path: "unchecked.txt", status: "added", added: 1, removed: 0, binary: false, size: 5 }],
    [],
  );
  const staleLedger = executeWrapUp({ project: repo, worktree: wtStale, files: staleTurn2.files, checks: staleTurn2.checks });
  assert.equal(staleLedger.merged, false, "Turn-2 unchecked edit must NOT merge via stale Turn-1 check");
  assert.equal(fs.existsSync(path.join(repo, "unchecked.txt")), false);

  // Round-2 data safety (c): Turn-1 VERIFIED -> Turn-2 unchecked changes -> Turn-3 wrap up must also stay unmerged.
  const staleTurn3 = sessionWrapUpHistory(
    [
      { seq: 1, at: 1, type: "check", data: { turnId: "t1", when: "after", command: "npm test", state: "passed", exit: 0, to: "tree1" } },
      { seq: 2, at: 2, type: "changes", data: { turnId: "t1", to: "tree1", files: [{ path: "proven.txt", status: "added", added: 1, removed: 0, binary: false, size: 3 }] } },
      { seq: 3, at: 3, type: "changes", data: { turnId: "t2", to: "tree2", files: [{ path: "unchecked.txt", status: "added", added: 1, removed: 0, binary: false, size: 5 }] } },
    ],
    [],
    [],
  );
  assert.equal(staleTurn3.checks.length, 0, "later turn changes must invalidate earlier turn checks");
  removeWorktree(repo, wtStale, true);

  // Round-3 data safety (d): 2-turn verified worktree (Turn 1 part1.js -> Turn 2 part2.js -> Turn 3 wrap up) MUST merge both!
  const wtMulti = createWorktree(repo, "ses_multi_verified", { rootDir: path.join(wtRoot, "wts") });
  fs.writeFileSync(path.join(wtMulti.path, "part1.js"), "export const p1 = 1;\n");
  fs.writeFileSync(path.join(wtMulti.path, "part2.js"), "export const p2 = 2;\n");
  const multiHist = sessionWrapUpHistory(
    [
      { seq: 1, at: 1, type: "check", data: { turnId: "t1", when: "after", command: "npm test", state: "passed", exit: 0, to: "tree1" } },
      { seq: 2, at: 2, type: "changes", data: { turnId: "t1", to: "tree1", files: [{ path: "part1.js", status: "added", added: 1, removed: 0, binary: false, size: 21 }] } },
      { seq: 3, at: 3, type: "check", data: { turnId: "t2", when: "after", command: "npm test", state: "passed", exit: 0, to: "tree2" } },
      { seq: 4, at: 4, type: "changes", data: { turnId: "t2", to: "tree2", files: [{ path: "part2.js", status: "added", added: 1, removed: 0, binary: false, size: 21 }] } },
    ],
    [],
    [],
  );
  assert.equal(multiHist.checks.length, 1, "Turn-2 verified check must survive Turn-1 changes");
  assert.equal(multiHist.checks[0]!.exit, 0);
  const multiLedger = executeWrapUp({ project: repo, worktree: wtMulti, files: multiHist.files, checks: multiHist.checks });
  assert.equal(multiLedger.merged, true, "2-turn verified worktree must merge cleanly");
  assert.equal(fs.readFileSync(path.join(repo, "part1.js"), "utf8"), "export const p1 = 1;\n");
  assert.equal(fs.readFileSync(path.join(repo, "part2.js"), "utf8"), "export const p2 = 2;\n");

  // Round-3 data safety (e): Same-turn stale check (write valid -> pass -> write BROKEN -> mid-turn wrap up) MUST NOT merge!
  const fSame = await fixture(t);
  execFileSync("git", ["add", "-A"], { cwd: fSame.project, env: GIT_ENV });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=t@local", "commit", "-qm", "base"], { cwd: fSame.project, env: GIT_ENV });
  const wtSame = createWorktree(fSame.project, fSame.id, { rootDir: path.join(fSame.root, "wts") });
  t.after(() => removeWorktree(fSame.project, wtSame, true));
  fSame.store.updateSession(fSame.id, { worktree: wtSame });
  await fSame.runs.prompt(fSame.id, fSame.script({
    do: [
      { write: ["value.js", 'export const value = "good"; // ok\n'] },
      { sh: "node --test" },
      { sleep: 350 },
      { write: ["value.js", 'export const value = "BROKEN_SAME_TURN";\n'] },
    ],
  }));
  await fSame.until(() => fSame.of("check").some((c) => c.state === "passed"), "same-turn passing check");
  await fSame.runs.steer(fSame.id, "please wrap up now");
  await fSame.until(() => fSame.of("turn.ended").length >= 1, "same-turn wrap-up end");
  assert.equal(fs.readFileSync(path.join(wtSame.path, "value.js"), "utf8"), 'export const value = "BROKEN_SAME_TURN";\n');
  assert.equal(fSame.of("result").at(-1)?.word, "UNCHECKED");
  const sameWrap = fSame.of("wrapup.done").at(-1);
  assert.equal(sameWrap?.merged, false, "same-turn stale check before later edit must NEVER auto-merge");
  assert.equal(fs.readFileSync(path.join(fSame.project, "value.js"), "utf8"), 'export const value = "good";\n');
});

test("5. Run passes live authorModel into Helpers for cross-family reviewer routing", { skip }, async (t) => {
  const f = await fixture(t);
  f.store.updateSession(f.id, { connection: "claude", model: "claude-opus-4-6" });
  const runInst = (f.runs as any).run(f.id);
  runInst.onCard({
    tool: { toolCallId: "sub1", name: "subagent", status: "pending", rawInput: { action: "message", agent: "cold-rev", profile: "reviewer", message: "Review diff" } },
    started: true, finished: false, output: "",
  });
  const helperEv = f.of("helper").find((h) => h.name === "cold-rev");
  assert.ok(helperEv?.model, "helper emitted with routed model");
  assert.notEqual(familyOf(helperEv.model), "anthropic", `expected cross-family model vs claude-opus-4-6, got ${helperEv.model}`);
});
