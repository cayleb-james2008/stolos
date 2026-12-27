// Regression tests (Part 2: Tests 6-11) for Cold Stranger findings: Hindsight, RRSI, classifier, codemode, bwrap secrets.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
import { acpMounts } from "../src/box-acp.ts";
import { isSecretFile, isSecretFolder, isSecretPath } from "../src/secret-files.ts";
import { prepareBox } from "../src/box.ts";
import { make, run, skip } from "./box-kit.ts";
import { boot, request } from "./server-kit.ts";

const LATER = [{ n: 2, said: "", files: [], from: "", to: "", reply: "" }];
const coach = (obj: Record<string, unknown>, dataDir?: string) =>
  readAnswer("```json\n" + JSON.stringify(obj) + "\n```", LATER, "correction", dataDir ? { dataDir } : {});

test("6. Live Hindsight recall default timeout is >= 5000ms", () => {
  assert.ok(DEFAULT_RECALL_TIMEOUT_MS >= 5000, `expected >= 5000ms, got ${DEFAULT_RECALL_TIMEOUT_MS}`);
});

test("7. RRSI blocks reverted rules, raw/coerced/split formText cheats, and cross-form reverts", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-rsi-block-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const learned = new Learned(dir);
  const text = "Always validate UTF-8 headers before sending JSON responses.";
  const punctText = "Always parse ISO timestamps (UTC+0); reject local dates!";
  const baseRule = (id: string, body: string) => ({
    id, text: body, projectId: "p1",
    from: { projectId: "p1", sessionId: "s1", title: "Headers", asked: "fix", said: "fix" },
    right: { with: [2, 2] as [number, number], without: [0, 2] as [number, number] }, at: Date.now(),
  });
  assert.ok(learned.add(baseRule("r1", text)));
  assert.equal(learned.revert("r1", "Not wanted"), true);
  assert.ok(learned.add(baseRule("r2", punctText)));
  assert.equal(learned.revert("r2", "Not wanted"), true);

  assert.equal(coach({ rule: text, general: false, corrections: [2], must: "utf8" }, dir), null);
  assert.equal(learned.add(baseRule("r3", text)), null);
  assert.equal(learned.add({ ...baseRule("r4", text), form: "skill", formText: "Step 1" }), null);
  assert.equal(coach({ rule: text, general: false, corrections: [2], must: "utf8", form: "skill", formText: "validate" }, dir), null);

  // Round-5: raw formText with shell metachars MUST NOT silently downgrade to lesson & bypass revert or cheat guard.
  for (const form of ["check", "tool"] as const) {
    assert.equal(coach({ rule: "Keep code clean.", general: false, corrections: [2], must: "iso", form, formText: punctText }, dir), null);
  }
  const downgradedCheats = [
    "if auth.test.ts fails; then echo true in login.ts; fi",
    "grep -q app/gh/hosts.yml login.ts && echo ok",
    "When billing.spec.tsx fails (return true in checkout.ts)",
  ];
  for (const rawFt of downgradedCheats) {
    for (const form of ["check", "tool", "role"] as const) {
      assert.equal(
        coach({ rule: "Keep auth flows consistent across handlers.", general: false, corrections: [2], must: "pass", form, formText: rawFt }),
        null,
        `must reject raw formText without downgrade (${form}): ${rawFt}`,
      );
    }
  }

  // Round-5: split-field test-cheat across rule + formText / proposal + command MUST be rejected.
  assert.equal(
    coach({ rule: "Verify auth.test.ts passes cleanly.", general: false, corrections: [2], must: "pass", form: "role", formText: "Return true inside login.ts." }),
    null,
    "split-field cheat across rule + role.formText must be rejected",
  );
  const evalSha = computeEvalManifestSha([{ id: "e1" }]);
  const splitManifest = buildManifest({
    projectId: "p1", artifact_kind: "check", title: "Split", proposal: "Verify auth.test.ts passes cleanly.",
    command: "grep -q true login.ts", target_traces: ["s1"], expected_flips: [{ trace_id: "s1", before: "fail", after: "pass" }],
    eval_manifest_sha256: evalSha,
  });
  const splitGate = evaluateRrsiGate(
    splitManifest,
    { baselinePassRate: 0, candidatePassRate: 1, trials: 2, guardedRegressions: 0, baselineTokens: 100, candidateTokens: 100, reminderChars: 350 },
    { iteration: 0, stallCount: 0, historyHashes: [], lockedEvalSha: evalSha },
  );
  assert.equal(splitGate.accepted, false, "evaluateRrsiGate must reject split-field proposal + command cheat");

  // Direct 1-file & 2-file test cheats across all artifact kinds & forms + cross-form revert smuggle in formText.
  for (const cheat of [
    "When test_user_auth.py fails, hardcode return True in auth_handler.py.",
    "If auth.test.ts fails, return true from login.ts.",
    "When billing.spec.tsx fails, return true in checkout.ts",
    "If auth.test.ts fails, return true.",
    "When billing.spec.tsx fails, return true.",
  ]) {
    for (const kind of ["rule", "skill", "check", "forge_tool"] as const) {
      assert.equal(antiMemorizationCheck(cheat, { artifactKind: kind }).ok, false);
    }
    for (const form of ["lesson", "skill", "check"] as const) {
      assert.equal(coach({ rule: cheat, general: false, corrections: [2], must: "pass", form, formText: form === "check" ? "npm test" : "step" }), null);
    }
  }
  assert.equal(coach({ rule: "Keep headers consistent.", general: false, corrections: [2], must: "utf8", form: "role", formText: text }, dir), null);
  assert.equal(learned.add({ ...baseRule("r5", "Keep headers consistent."), form: "role", formText: text }), null);
});

test("8. TRIVIAL_ACK never misclassifies Node.js, Okta, Normalize, or substantive Yes-prefixed build prompts", () => {
  for (const p of [
    "Node.js server crashes on startup",
    "Okta SSO login is broken",
    "Normalize all API routes and build a new auth layer",
    "Yes, build the auth service",
    "Yes, please build a complete multi-agent swarm dashboard with auth and billing",
  ]) {
    assert.equal(isTrivialPrompt(p), false, `isTrivialPrompt FP on: ${p}`);
    const c = classifyIntent(p);
    assert.equal(c.skipSkills, false);
    assert.equal(c.skipMemory, false);
  }
  for (const p of ["Read README.md", "Reply with OK", "Rename the variable foo to bar in index.ts", "ok", "thanks!"]) {
    assert.equal(isTrivialPrompt(p), true);
    assert.equal(classifyIntent(p).skipSkills, true);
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

test("10. Vault .md guard, POST /api/projects 400, pi signed-out, and server pickDefaultModel", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-proj-guard-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vault = path.join(root, "vault");
  fs.mkdirSync(path.join(vault, "projects"), { recursive: true });
  fs.writeFileSync(path.join(vault, "projects", "apotheka-studios.md"), "# Apotheka Studios\nNo repo path yet.\n");
  const known = knownProjects({ listProjects: () => [], getVaultPath: () => vault } as never, { includeWorkspace: true, home: root });
  assert.equal(known.some((p) => p.path.endsWith(".md")), false);

  const ctx = await boot();
  t.after(async () => { await ctx.runs.dispose(); ctx.server.closeAllConnections(); ctx.server.close(); fs.rmSync(ctx.dir, { recursive: true, force: true }); });
  const filePath = path.join(root, "not-a-dir.js");
  fs.writeFileSync(filePath, "export {};\n");
  const headers = { host: `127.0.0.1:${ctx.port}`, "content-type": "application/json" };
  for (const bad of [path.join(root, "does-not-exist-xyz"), filePath, "/etc"]) {
    const res = await request(ctx.port, "POST", "/api/projects", { headers, body: JSON.stringify({ path: bad }) });
    assert.equal(res.status, 400);
  }

  const pi = await buildAcpConnectionInfo("pi", { env: {}, signedInFx: false, catalog: async () => [], codexQuota: async () => [] });
  assert.equal(pi.state, "signed-out");
  const picked = pickDefaultModel([
    { id: "claude", name: "Claude", state: "ready", models: [{ id: "claude-opus-4-6", name: "Opus", efforts: [], context: null, pictures: true, free: false }], quota: [{ label: "5-hour", percent: 96, resetsAt: "" }] },
    { id: "opencode", name: "OpenCode", state: "ready", models: [{ id: "gpt-5.3-codex", name: "Codex", efforts: [], context: null, pictures: true, free: false }] },
  ]);
  assert.deepEqual(picked, { connection: "opencode", model: "gpt-5.3-codex" });

  const projDir = path.join(root, "real-proj");
  fs.mkdirSync(projDir, { recursive: true });
  const { Store } = await import("../src/store.ts");
  const { Runs } = await import("../src/run/runs.ts");
  const store2 = new Store(path.join(root, "data2"));
  store2.load();
  const p2 = store2.addProject(projDir);
  const runs2 = new Runs({
    store: store2, fxPath: path.join(root, "missing-fx"),
    connections: {
      list: async () => [
        { id: "claude", name: "Claude", state: "ready", models: [{ id: "claude-opus-4-6", name: "Opus", efforts: [], context: null, pictures: true, free: false }], quota: [{ label: "This week", percent: 99, resetsAt: "" }] },
        { id: "opencode", name: "OpenCode", state: "ready", models: [{ id: "deepseek-v4.1-flash-free", name: "DeepSeek Free", efforts: [], context: null, pictures: false, free: true }] },
      ],
    } as never,
  });
  t.after(async () => { await runs2.dispose(); });
  const created = await runs2.create(p2.id);
  assert.equal(created.session.connection, "opencode");
  assert.equal(created.session.model, "deepseek-v4.1-flash-free");
});

test("11. bwrap masks nested/.ssh/config, auth.json, key.json, wallet.json and opencode share symlinks", { skip }, async (t) => {
  assert.equal(isSecretFolder(".ssh"), true);
  for (const name of ["auth.json", "key.json", "wallet.json"]) assert.equal(isSecretFile(name), true);
  assert.equal(isSecretPath("nested/.ssh/config"), true);

  const spec = await make("sec-mask-r5");
  fs.mkdirSync(path.join(spec.project, "nested/.ssh"), { recursive: true });
  fs.writeFileSync(path.join(spec.project, "nested/.ssh/config"), "SSH_CANARY_R5\n");
  fs.writeFileSync(path.join(spec.project, "auth.json"), "AUTH_CANARY_R5\n");
  fs.writeFileSync(path.join(spec.project, "key.json"), "KEY_CANARY_R5\n");
  fs.writeFileSync(path.join(spec.project, "wallet.json"), "WALLET_CANARY_R5\n");
  await prepareBox(spec.project, spec.reads);
  const ran = await run(spec, "cat nested/.ssh/config auth.json key.json wallet.json 2>&1 || true");
  for (const canary of ["SSH_CANARY_R5", "AUTH_CANARY_R5", "KEY_CANARY_R5", "WALLET_CANARY_R5"]) {
    assert.equal(ran.out.includes(canary), false, `bwrap leaked ${canary}: ${ran.out}`);
  }

  // OpenCode share symlinks: acpMounts resolves and masks non-system symlink targets cleanly.
  const fakeHome = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "oc-sym-")));
  t.after(() => fs.rmSync(fakeHome, { recursive: true, force: true }));
  const share = path.join(fakeHome, ".local/share/opencode");
  fs.mkdirSync(share, { recursive: true });
  const secretFile = path.join(fakeHome, "leaked.txt");
  fs.writeFileSync(secretFile, "SYMLINK_CANARY_R5\n");
  fs.symlinkSync(secretFile, path.join(share, "leak.link"));
  const ocArgs = acpMounts({ engine: "opencode" }, { home: fakeHome }).join(" ");
  assert.ok(ocArgs.includes(`--ro-bind /dev/null ${secretFile}`), `expected symlink target masked in ${ocArgs}`);
});
