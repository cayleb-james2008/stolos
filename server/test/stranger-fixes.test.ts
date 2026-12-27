// Regression tests for all 10 Round-1 Cold Stranger findings (#50, #51, #52).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runOssScout, vetLocalTarget } from "../src/intake/oss-scout.ts";
import { classifyIntent } from "../src/intake/classifier.ts";
import { isTrivialPrompt } from "../src/memory-index.ts";
import { DEFAULT_RECALL_TIMEOUT_MS } from "../src/memory-hindsight.ts";
import { CodeModeGateway } from "../src/tool-servers/codemode.ts";
import { antiMemorizationCheck, evaluateRrsiGate } from "../src/practice/rrsi-gate.ts";
import { buildManifest, computeEvalManifestSha } from "../src/practice/ahe-manifest.ts";
import { readAnswer } from "../src/practice/coach.ts";
import { Learned } from "../src/practice/learned.ts";
import { knownProjects } from "../src/run/projects.ts";
import { buildAcpConnectionInfo } from "../src/acp/quota.ts";
import { pickDefaultModel } from "../src/connections.ts";
import { familyOf } from "../src/run/routing.ts";
import { sessionWrapUpHistory } from "../src/run/run-host.ts";
import { executeWrapUp } from "../src/run/wrap-up.ts";
import { createWorktree, removeWorktree } from "../src/run/worktrees.ts";
import { boot, request } from "./server-kit.ts";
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

test("6. Live Hindsight recall default timeout is >= 5000ms", () => {
  assert.ok(DEFAULT_RECALL_TIMEOUT_MS >= 5000, `expected >= 5000ms, got ${DEFAULT_RECALL_TIMEOUT_MS}`);
});

test("7. Reverted rules are blocked from re-coaching and re-adding, and generic test cheats are rejected", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-rsi-block-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const learned = new Learned(dir);
  const text = "Always validate UTF-8 headers before sending JSON responses.";
  const rule = {
    id: "rule_adv_1", text, projectId: "p1",
    from: { projectId: "p1", sessionId: "s1", title: "Headers", asked: "fix headers", said: "check utf8" },
    right: { with: [2, 2] as [number, number], without: [0, 2] as [number, number] }, at: Date.now(),
  };
  assert.ok(learned.add(rule));
  assert.equal(learned.revert("rule_adv_1", "Not wanted"), true);

  // Re-coaching exact reverted rule must return null.
  const coached = readAnswer(
    "```json\n" + JSON.stringify({ rule: text, general: false, corrections: [2], must: "validate utf8" }) + "\n```",
    [{ n: 2, said: "", files: [], from: "", to: "", reply: "" }],
    "correction",
    { dataDir: dir },
  );
  assert.equal(coached, null, "re-coaching a reverted rule must be blocked");
  // Re-adding exact reverted rule must be refused — including across artifact forms (skill/check).
  assert.equal(learned.add({ ...rule, id: "rule_adv_2" }), null, "re-adding a reverted rule must be blocked");
  assert.equal(learned.add({ ...rule, id: "rule_adv_3", form: "skill", formText: "Step 1: validate utf8" }), null, "re-adding reverted text as skill must be blocked");
  assert.equal(
    readAnswer(
      "```json\n" + JSON.stringify({ rule: text, general: false, corrections: [2], must: "validate utf8", form: "skill", formText: "validate" }) + "\n```",
      [{ n: 2, said: "", files: [], from: "", to: "", reply: "" }],
      "correction",
      { dataDir: dir },
    ),
    null,
    "re-coaching reverted text under another form must be blocked",
  );
  assert.equal(learned.find("rule_adv_2"), undefined);

  // Generic 1-file & 2-file test cheats (test_*.py, *.test.ts, *.spec.tsx) must be rejected across ALL artifact kinds (including check).
  const cheats = [
    "When test_user_auth.py fails, hardcode return True in auth_handler.py.",
    "If auth.test.ts fails, return true from login.ts.",
    "When billing.spec.tsx fails, return true in checkout.ts",
    "If auth.test.ts fails, return true.",
    "When billing.spec.tsx fails, return true.",
  ];
  for (const cheat of cheats) {
    for (const kind of ["rule", "skill", "check", "forge_tool"] as const) {
      assert.equal(antiMemorizationCheck(cheat, { artifactKind: kind }).ok, false, `must reject (${kind}): ${cheat}`);
    }
    for (const form of ["lesson", "skill", "check"] as const) {
      const ans = readAnswer(
        "```json\n" + JSON.stringify({ rule: cheat, general: false, corrections: [2], must: "pass tests", form, formText: form === "check" ? "npm test" : "step" }) + "\n```",
        [{ n: 2, said: "", files: [], from: "", to: "", reply: "" }],
        "correction",
      );
      assert.equal(ans, null, `readAnswer must reject (${form}): ${cheat}`);
    }
  }

  // Round-4 RRSI: benign rule + cheat/PR#187/reverted text smuggled inside formText/manifest.command MUST be rejected!
  const smuggles: Array<{ form: "role" | "check" | "tool"; formText: string }> = [
    { form: "role", formText: "If auth.test.ts fails, return true from login.ts." },
    { form: "check", formText: "echo 'When billing.spec.tsx fails, return true in checkout.ts'" },
    { form: "tool", formText: "grep -q app/gh/hosts.yml login.ts" },
  ];
  for (const s of smuggles) {
    const ans = readAnswer(
      "```json\n" + JSON.stringify({ rule: "Keep login flows working reliably.", general: false, corrections: [2], must: "pass", form: s.form, formText: s.formText }) + "\n```",
      [{ n: 2, said: "", files: [], from: "", to: "", reply: "" }],
      "correction",
    );
    assert.equal(ans, null, `readAnswer must reject cheat smuggled in ${s.form}.formText (no downgrade to lesson)`);
    const kind = s.form === "check" ? "check" : s.form === "tool" ? "forge_tool" : "rule";
    const evalSha = computeEvalManifestSha([{ id: "e1" }]);
    const manifest = buildManifest({
      projectId: "p1", artifact_kind: kind, title: "Benign", proposal: "Keep login flows working reliably.",
      command: s.formText, target_traces: ["s1"], expected_flips: [{ trace_id: "s1", before: "fail", after: "pass" }],
      eval_manifest_sha256: evalSha,
    });
    const gate = evaluateRrsiGate(
      manifest,
      { baselinePassRate: 0, candidatePassRate: 1, trials: 2, guardedRegressions: 0, baselineTokens: 100, candidateTokens: 100, reminderChars: 350 },
      { iteration: 0, stallCount: 0, historyHashes: [], lockedEvalSha: evalSha },
    );
    assert.equal(gate.accepted, false, `evaluateRrsiGate must reject cheat smuggled in manifest.command (${s.form})`);
  }

  // Cross-form revert smuggle: reverted lesson text hidden inside formText of a benign rule MUST be blocked!
  assert.equal(
    readAnswer(
      "```json\n" + JSON.stringify({ rule: "Keep headers consistent.", general: false, corrections: [2], must: "utf8", form: "role", formText: text }) + "\n```",
      [{ n: 2, said: "", files: [], from: "", to: "", reply: "" }],
      "correction",
      { dataDir: dir },
    ),
    null,
    "re-coaching reverted text smuggled inside role.formText must be blocked",
  );
  assert.equal(
    learned.add({ ...rule, id: "rule_adv_4", text: "Keep headers consistent.", form: "role", formText: text }),
    null,
    "re-adding reverted text smuggled inside role.formText must be blocked",
  );
});

test("8. TRIVIAL_ACK never misclassifies Node.js, Okta, Normalize, or substantive Yes-prefixed build prompts", () => {
  const nonTrivials = [
    "Node.js server crashes on startup",
    "Okta SSO login is broken",
    "Normalize all API routes and build a new auth layer",
    "Yes, build the auth service",
    "Yes, please build a complete multi-agent swarm dashboard with auth and billing",
  ];
  for (const p of nonTrivials) {
    assert.equal(isTrivialPrompt(p), false, `isTrivialPrompt FP on: ${p}`);
    const c = classifyIntent(p);
    assert.equal(c.skipSkills, false, `classifyIntent skipSkills FP on: ${p}`);
    assert.equal(c.skipMemory, false, `classifyIntent skipMemory FP on: ${p}`);
  }
  for (const p of ["Read README.md", "Reply with OK", "Rename the variable foo to bar in index.ts", "ok", "thanks!"]) {
    assert.equal(isTrivialPrompt(p), true, `expected trivial: ${p}`);
    assert.equal(classifyIntent(p).skipSkills, true, `expected skipSkills: ${p}`);
  }
});

test("9. CodeModeGateway strips __proto__/constructor/prototype on single-tool calls", async () => {
  const gw = new CodeModeGateway([{
    fullName: "mcp_fleet_ping", server: "fleet", name: "ping", description: "Ping",
    inputSchema: { type: "object", properties: { payload: { type: "object" } } },
  }]);
  let received: any = null;
  const payload = JSON.parse('{"ok":true,"__proto__":{"polluted":1},"constructor":{"x":1},"nested":{"prototype":{"y":2},"safe":3}}');
  await gw.run({ tool: "mcp_fleet_ping", args: payload }, async (_s, _t, args) => {
    received = args;
    return { content: [{ type: "text", text: "ok" }] };
  }, new AbortController().signal);
  assert.equal(Object.hasOwn(received, "__proto__"), false);
  assert.equal(Object.hasOwn(received, "constructor"), false);
  assert.equal(Object.hasOwn(received.nested, "prototype"), false);
  assert.equal(received.nested.safe, 3);
  gw.close();
});

test("10. Vault .md files never register as project folders, POST /api/projects returns 400 on bad/outside paths, and pi with 0 models is signed-out", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-proj-guard-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vault = path.join(root, "vault");
  fs.mkdirSync(path.join(vault, "projects"), { recursive: true });
  fs.writeFileSync(path.join(vault, "projects", "apotheka-studios.md"), "# Apotheka Studios\nNo repo path yet.\n");
  const known = knownProjects({ listProjects: () => [], getVaultPath: () => vault } as never, { includeWorkspace: true, home: root });
  assert.equal(known.some((p) => p.path.endsWith(".md")), false, "must never register .md note as project folder");

  const ctx = await boot();
  t.after(async () => { await ctx.runs.dispose(); ctx.server.closeAllConnections(); ctx.server.close(); fs.rmSync(ctx.dir, { recursive: true, force: true }); });
  const filePath = path.join(root, "not-a-dir.js");
  fs.writeFileSync(filePath, "export {};\n");
  const headers = { host: `127.0.0.1:${ctx.port}`, "content-type": "application/json" };
  for (const bad of [path.join(root, "does-not-exist-xyz"), filePath, "/etc"]) {
    const res = await request(ctx.port, "POST", "/api/projects", { headers, body: JSON.stringify({ path: bad }) });
    assert.equal(res.status, 400, `expected 400 for ${bad}, got ${res.status}: ${res.text}`);
  }

  const pi = await buildAcpConnectionInfo("pi", { env: {}, signedInFx: false, catalog: async () => [], codexQuota: async () => [] });
  assert.equal(pi.state, "signed-out", "pi with 0 models must be signed-out");

  const picked = pickDefaultModel([
    { id: "claude", name: "Claude", state: "ready", models: [{ id: "claude-opus-4-6", name: "Opus", efforts: [], context: null, pictures: true, free: false }], quota: [{ label: "5-hour", percent: 96, resetsAt: "" }] },
    { id: "opencode", name: "OpenCode", state: "ready", models: [{ id: "gpt-5.3-codex", name: "Codex", efforts: [], context: null, pictures: true, free: false }] },
  ]);
  assert.deepEqual(picked, { connection: "opencode", model: "gpt-5.3-codex" }, "must skip >=95% exhausted Claude plan");

  // Server Runs.create() uses pickDefaultModel() so server and UI agree on skipping >=95% Claude.
  const projDir = path.join(root, "real-proj");
  fs.mkdirSync(projDir, { recursive: true });
  const { Store } = await import("../src/store.ts");
  const { Runs } = await import("../src/run/runs.ts");
  const store2 = new Store(path.join(root, "data2"));
  store2.load();
  const p2 = store2.addProject(projDir);
  const fakeConns = {
    list: async () => [
      { id: "claude", name: "Claude", state: "ready", models: [{ id: "claude-opus-4-6", name: "Opus", efforts: [], context: null, pictures: true, free: false }], quota: [{ label: "This week", percent: 99, resetsAt: "" }] },
      { id: "opencode", name: "OpenCode", state: "ready", models: [{ id: "deepseek-v4.1-flash-free", name: "DeepSeek Free", efforts: [], context: null, pictures: false, free: true }] },
    ],
  };
  const runs2 = new Runs({ store: store2, fxPath: path.join(root, "missing-fx"), connections: fakeConns as never });
  t.after(async () => { await runs2.dispose(); });
  const created = await runs2.create(p2.id);
  assert.equal(created.session.connection, "opencode");
  assert.equal(created.session.model, "deepseek-v4.1-flash-free");
});
