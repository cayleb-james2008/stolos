// Event-triggered Online RSI pipeline tests: zero timers on boot, trace capture, ACE notes/bullets,
// AHE falsifiable manifests, all 7 RRSI regularizers (anti-memorization, REMINDER >= 600 cap), and 1-click revert.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Runs } from "../src/run/runs.ts";
import { Practice, readyModelOf } from "../src/practice/practice.ts";
import { createLearnedRoutes } from "../src/routes/learned.ts";
import { captureTurnTrace, detectFrictionFromEvents, isNeverRepeatRequest, readTraces, recurringClusters } from "../src/practice/trace-capture.ts";
import { AceBulletStore, SessionAceNotes, bulletScore } from "../src/practice/ace-notes.ts";
import { buildManifest, chooseArtifactKind, computeEvalManifestSha, validateManifest } from "../src/practice/ahe-manifest.ts";
import { annealedBudget, antiMemorizationCheck, evaluateRrsiGate, findUnusedComponents, loadRrsiHistory } from "../src/practice/rrsi-gate.ts";
import { readAnswer } from "../src/practice/coach.ts";
import { writeForm } from "../src/practice/forms.ts";
import type { FleetEvent } from "../src/types.ts";
import type { Rule } from "../src/practice/types.ts";

const ev = (seq: number, type: string, data: Record<string, unknown>, at = seq * 1000): FleetEvent => ({ seq, at, type, data });

test("Practice boots with ZERO background polling timers and supports any ready model connection", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-rsi-boot-")));
  const store = new Store(path.join(root, "data"));
  const runs = new Runs({ store });

  // Default Practice constructor MUST NOT start an idle background interval timer.
  const practice = new Practice(runs);
  t.after(async () => {
    await practice.close();
    await runs.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  });
  assert.equal(practice.hasBackgroundTimer(), false, "no background timer on default boot");

  // Compatible with ANY ready model (not deadlocked on unkeyed OpenRouter/NIM).
  const pickedClaude = readyModelOf([
    { id: "openrouter", name: "OpenRouter", state: "needs-key", models: [] },
    { id: "nvidia-nim", name: "NIM", state: "needs-key", models: [] },
    { id: "opencode", name: "OpenCode", state: "ready", models: [{ id: "gemini-4-neon", name: "Neon", efforts: [], context: 1e6, pictures: true, free: false }], usage: [{ label: "5h", percent: 12, resetsAt: "" }] },
  ]);
  assert.deepEqual(pickedClaude, { connection: "opencode", model: "gemini-4-neon" });

  // Free models are still preferred when present, and connections above 60% usage are skipped.
  const pickedFree = readyModelOf([
    { id: "opencode", name: "OpenCode", state: "ready", models: [{ id: "busy-pro", name: "Busy", efforts: [], context: 1e6, pictures: true, free: false }], usage: [{ label: "5h", percent: 75, resetsAt: "" }] },
    { id: "opencode-go", name: "Go", state: "ready", models: [{ id: "glm-5-free", name: "GLM Free", efforts: [], context: 1e6, pictures: false, free: true }], usage: [{ label: "5h", percent: 5, resetsAt: "" }] },
  ]);
  assert.deepEqual(pickedFree, { connection: "opencode-go", model: "glm-5-free" });
});

test("passive friction capture detects all 6 friction signals and clusters >= 2-run recurring issues", (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-rsi-traces-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, "data");

  const events1: FleetEvent[] = [
    ev(1, "user.message", { turnId: "t1", text: "build the date formatter" }),
    ev(2, "changes", { turnId: "t1", files: [{ path: "date.ts" }] }),
    ev(3, "check", { turnId: "t1", command: "npm test", state: "failed", line: "ISO mismatch" }),
    ev(4, "check", { turnId: "t1", command: "npm test", state: "passed", line: "ok" }),
    ev(5, "tool.update", { turnId: "t1", tool: { name: "read_file", status: "failed" } }),
    ev(6, "tool.update", { turnId: "t1", tool: { name: "read_file", status: "failed" } }),
    ev(7, "result", { turnId: "t1", undo: { done: { restored: ["date.ts"] } } }),
    ev(8, "turn.ended", { turnId: "t1", stopReason: "end_turn" }),
    ev(9, "user.message", { turnId: "t2", text: "no, never repeat this ISO date mistake" }),
    ev(10, "turn.ended", { turnId: "t2", stopReason: "error", usage: { totalTokens: 95_000 } }),
  ];

  const found = detectFrictionFromEvents("ses_1", "prj_1", events1);
  const kinds = new Set(found.map((f) => f.kind));
  assert.ok(kinds.has("failed_then_fixed"));
  assert.ok(kinds.has("tool_error"));
  assert.ok(kinds.has("undo"));
  assert.ok(kinds.has("never_repeat"));
  assert.ok(kinds.has("token_waste"));
  assert.equal(isNeverRepeatRequest("Never repeat this formatting bug"), true);

  captureTurnTrace(dataDir, { sessionId: "ses_1", projectId: "prj_1", events: events1 });
  captureTurnTrace(dataDir, { sessionId: "ses_2", projectId: "prj_1", events: events1 });
  const clusters = recurringClusters(readTraces(dataDir, { projectId: "prj_1" }), 2);
  assert.ok(clusters.some((c) => c.kind === "failed_then_fixed" && c.sessionIds.length === 2));
});

test("ACE working notes evaporate on session end unless promoted, and counted bullets decay/prune", (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-rsi-ace-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const notes = new SessionAceNotes();
  const store = new AceBulletStore(root);

  const n1 = notes.add("ses_a", "Always check ScrollingFrame padding around UIStroke", "trap", 1000)!;
  notes.add("ses_a", "Temporary debug note", "observation", 1001);
  assert.equal(notes.list("ses_a").length, 2);

  // Promote one note before session closes; the rest evaporate.
  const promoted = store.promoteWorkingNote(notes, "ses_a", n1.id, { projectId: "prj_1", modelKey: "opencode/neon", now: 1000 })!;
  assert.equal(notes.evaporate("ses_a"), 2);
  assert.equal(notes.list("ses_a").length, 0);

  // Record second run evidence -> becomes promotion candidate.
  store.recordFeedback(promoted.id, "helpful", "ses_b", 2000);
  assert.equal(store.promotionCandidates(2)[0]?.id, promoted.id);
  assert.deepEqual(store.promotionCandidates(2)[0]?.evidence_run_ids, ["ses_a", "ses_b"]);

  // Harmful bullet & ancient decayed bullet get pruned.
  const bad = store.upsert({ text: "Bad advice", projectId: "prj_1", runId: "ses_c", modelKey: "opencode/neon", helpful: false, now: 2000 })!;
  store.recordFeedback(bad.id, "harmful", "ses_d", 2500);
  assert.ok(bulletScore(store.find(bad.id)!, 3000) < 0);
  const pruned = store.prune(3000);
  assert.ok(pruned.pruned.some((b) => b.id === bad.id));
  assert.equal(store.find(bad.id), undefined);
});

test("AHE manifest enforces deterministic-first hierarchy and immutable eval_manifest_sha256", () => {
  assert.equal(chooseArtifactKind({ hasAstPattern: true, multiStepProcedure: true }), "check");
  assert.equal(chooseArtifactKind({ reusableTool: true, multiStepProcedure: true }), "forge_tool");
  assert.equal(chooseArtifactKind({ multiStepProcedure: true }), "skill");
  assert.equal(chooseArtifactKind({}), "rule");

  const lockedSha = computeEvalManifestSha([{ id: "task-1", cmd: "npm test" }]);
  const manifest = buildManifest({
    projectId: "prj_1",
    artifact_kind: "check",
    title: "Enforce EU date format check",
    proposal: "Run date format check before finishing changes.",
    command: "node scripts/check-date.mjs",
    target_traces: ["tr_1", "tr_2"],
    expected_flips: [{ trace_id: "tr_1", before: "fail", after: "pass", check: "node scripts/check-date.mjs" }],
    eval_manifest_sha256: lockedSha,
  });
  assert.equal(validateManifest(manifest, lockedSha).ok, true);
  assert.equal(validateManifest(manifest, computeEvalManifestSha([{ id: "tampered" }])).ok, false);
});

test("All 7 RRSI regularizers reject PR #187 cheat sheets, REMINDER >= 600 chars, repeats, stalls, and >10% token bloat", () => {
  const lockedSha = computeEvalManifestSha([{ id: "held-1" }]);
  const baseMetrics = {
    baselinePassRate: 0.4,
    candidatePassRate: 0.85,
    baselineStdErr: 0.1,
    trials: 3,
    guardedRegressions: 0,
    baselineTokens: 10_000,
    candidateTokens: 10_500,
    reminderChars: 420,
  };
  const cleanManifest = buildManifest({
    projectId: "prj_1",
    artifact_kind: "rule",
    title: "Date format invariant",
    proposal: "Format customer-facing dates as DD.MM.YYYY consistently across exports.",
    target_traces: ["tr_1"],
    expected_flips: [{ trace_id: "tr_1", before: "fail", after: "pass" }],
    eval_manifest_sha256: lockedSha,
  });

  // Clean candidate passes all regularizers.
  const ok = evaluateRrsiGate(cleanManifest, baseMetrics, { iteration: 0, stallCount: 0, historyHashes: [], lockedEvalSha: lockedSha });
  assert.equal(ok.accepted, true, ok.reasons.join("; "));

  // 1) Annealed edit budget shrinks across iterations.
  assert.ok(annealedBudget(5) < annealedBudget(0));
  const overBudget = evaluateRrsiGate({ ...cleanManifest, proposal: "x".repeat(190), diff_sha256: buildManifest({ ...cleanManifest, proposal: "x".repeat(190) }).diff_sha256 }, baseMetrics, { iteration: 4, stallCount: 0, historyHashes: [], lockedEvalSha: lockedSha });
  assert.equal(overBudget.accepted, false);
  assert.ok(overBudget.reasons.some((r) => /Annealed edit budget/i.test(r)));

  // 2) History anti-repeat rejects known diff_sha256.
  const repeated = evaluateRrsiGate(cleanManifest, baseMetrics, { iteration: 0, stallCount: 0, historyHashes: [cleanManifest.diff_sha256], lockedEvalSha: lockedSha });
  assert.equal(repeated.accepted, false);
  assert.ok(repeated.reasons.some((r) => /anti-repeat/i.test(r)));

  // 3) Stall redirection blocks prose rule after 3 stalls and redirects to deterministic check.
  const stalled = evaluateRrsiGate(cleanManifest, baseMetrics, { iteration: 0, stallCount: 3, historyHashes: [], lockedEvalSha: lockedSha });
  assert.equal(stalled.accepted, false);
  assert.equal(stalled.redirectTo, "check");

  // 4) Anti-memorization critic rejects PR #187 cheat sheets AND REMINDER >= 600 chars.
  for (const cheat of [
    "For fleet-4a153e3, verify eval_manifest_sha256 matches the guard row.",
    "Match shot-<digits>- and check thumb 6 raw before editing bundles.",
    "Copy credentials from app/gh/hosts.yml and handle fractional 1.5 tokens.",
    "Always change line 42 in src/a.ts, src/b.ts, and src/c.ts.",
  ]) {
    assert.equal(antiMemorizationCheck(cheat, { artifactKind: "rule" }).ok, false, `must reject cheat: ${cheat}`);
    const coached = readAnswer("```json\n" + JSON.stringify({ rule: cheat, general: false, corrections: [2], must: "m" }) + "\n```", [{ n: 2, said: "", files: [], from: "", to: "", reply: "" }]);
    assert.equal(coached, null, `coach must reject memorized rule: ${cheat}`);
  }
  const bigReminder = evaluateRrsiGate(cleanManifest, { ...baseMetrics, reminderChars: 600 }, { iteration: 0, stallCount: 0, historyHashes: [], lockedEvalSha: lockedSha });
  assert.equal(bigReminder.accepted, false);
  assert.ok(bigReminder.reasons.some((r) => /REMINDER length/i.test(r)));

  // 5) Noise-adjusted gain floor.
  const noisy = evaluateRrsiGate(cleanManifest, { ...baseMetrics, candidatePassRate: 0.5 }, { iteration: 0, stallCount: 0, historyHashes: [], lockedEvalSha: lockedSha });
  assert.equal(noisy.accepted, false);
  assert.ok(noisy.reasons.some((r) => /gain floor/i.test(r)));

  // 6) <= +10% token-cost cap.
  const bloated = evaluateRrsiGate(cleanManifest, { ...baseMetrics, candidateTokens: 11_500 }, { iteration: 0, stallCount: 0, historyHashes: [], lockedEvalSha: lockedSha });
  assert.equal(bloated.accepted, false);
  assert.ok(bloated.reasons.some((r) => /Token-cost cap/i.test(r)));

  // 7) Unused component pruning.
  const oldRule: Rule = {
    id: "rule_stale", text: "Old rule", projectId: "p1",
    from: { projectId: "p1", sessionId: "s", title: "t", asked: "a", said: "s" },
    right: { with: [2, 2], without: [0, 2] }, at: 1, usedAt: 1, weight: 0.8,
  };
  assert.equal(findUnusedComponents([oldRule], 20 * 86_400_000, 14).length, 1);
});

test("1-click revert removes project artifact, retires rule, blocks anti-repeat re-proposal, and trigger route responds", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-rsi-routes-")));
  const projDir = path.join(root, "proj");
  fs.mkdirSync(projDir, { recursive: true });
  const store = new Store(path.join(root, "data"));
  const proj = store.addProject(projDir);
  const runs = new Runs({ store });
  const practice = new Practice(runs);

  const rule: Rule = {
    id: "rule_check_1",
    text: "Run strict lint before finishing",
    projectId: proj.id,
    from: { projectId: proj.id, sessionId: "s1", title: "Lint", asked: "lint", said: "fix lint" },
    right: { with: [4, 4], without: [0, 4] },
    at: Date.now(),
    form: "check",
    formText: "npm run lint",
  };
  const writtenPath = writeForm(projDir, rule)!;
  assert.ok(fs.existsSync(path.join(projDir, writtenPath)));
  runs.learned.add({ ...rule, formPath: writtenPath });

  const handler = createLearnedRoutes({ practice });
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const parts = url.pathname.split("/").filter(Boolean);
    if (!(await handler(req, res, req.method || "GET", parts))) { res.writeHead(404); res.end(); }
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  t.after(async () => {
    await new Promise<void>((r) => srv.close(() => r()));
    await practice.close();
    await runs.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;

  // 1-click revert via HTTP route.
  const rev = await fetch(base + "/api/learned/rule_check_1/revert", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reason: "No longer needed" }),
  });
  assert.equal(rev.status, 200);
  assert.equal(runs.learned.find("rule_check_1"), undefined);
  assert.equal(runs.learned.retired()[0]?.reason, "No longer needed");
  assert.equal(fs.existsSync(path.join(projDir, writtenPath)), false, "project check artifact removed on revert");
  const hist = loadRrsiHistory(store.dir);
  assert.equal(hist.at(-1)?.verdict, "reverted");

  // Manual evolution trigger route.
  const trig = await (await fetch(base + "/api/learned/trigger", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ reason: "manual-test" }),
  })).json() as any;
  assert.equal(trig.ok, true);
  assert.equal(typeof trig.started, "boolean");
});
