// Regression tests (Part 1: Tests 1-5) for Cold Stranger findings: oss_scout, wrap-up, /compact, helpers.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runOssScout, vetLocalTarget } from "../src/intake/oss-scout.ts";
import { familyOf } from "../src/run/routing.ts";
import { sessionWrapUpHistory } from "../src/run/run-host.ts";
import { executeWrapUp } from "../src/run/wrap-up.ts";
import { fixture, skip } from "./run-harness.ts";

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

test("3 & 4. Wrap-up suppresses checks/splits, Turn-2 wrap-up sees Turn-1 proof, and /compact keeps [Continuity] + WRAP-UP PINNED", { skip }, async (t) => {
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

  // A wrap-up calls only that proven which was checked after the last change. Turn-2 sees Turn-1's proof.
  const passed = (turnId: string, to: string) => ({ type: "check", data: { turnId, when: "after", command: "npm test", state: "passed", exit: 0, to } });
  const changed = (turnId: string, to: string, file: string) => ({ type: "changes", data: { turnId, to, files: [{ path: file, status: "added", added: 1, removed: 0, binary: false, size: 3 }] } });
  const history = (events: { type: string; data: Record<string, unknown> }[], files: any[] = []) =>
    sessionWrapUpHistory(events.map((e, i) => ({ seq: i + 1, at: i + 1, ...e })), files, []);
  const proven = (h: ReturnType<typeof history>) => executeWrapUp(h).proven.filter((line) => line.startsWith("check passed"));
  assert.deepEqual(proven(history([passed("t1", "tree1"), changed("t1", "tree1", "proven.txt")])), ["check passed: npm test"]);
  // A pass from before the work never covers a failure after it.
  const broken = history([
    { type: "check", data: { turnId: "t1", when: "after", command: "npm test", state: "failed", exit: 1, to: "tree_bad" } },
    { type: "check", data: { turnId: "t1", when: "before", command: "npm test", state: "passed", exit: 0 } },
    changed("t1", "tree_bad", "broken.txt"),
  ]);
  assert.deepEqual(proven(broken), []);
  // Nor does an old pass cover what was changed afterwards, in this turn or a later one.
  const unchecked = { path: "unchecked.txt", status: "added", added: 1, removed: 0, binary: false, size: 5 };
  assert.deepEqual(proven(history([passed("t1", "tree1"), changed("t1", "tree1", "proven.txt")], [unchecked])), []);
  assert.deepEqual(proven(history([passed("t1", "tree1"), changed("t1", "tree1", "proven.txt"), changed("t2", "tree2", "unchecked.txt")])), []);
  const both = history([passed("t1", "tree1"), changed("t1", "tree1", "part1.js"), passed("t2", "tree2"), changed("t2", "tree2", "part2.js")]);
  assert.deepEqual(proven(both), ["check passed: npm test"]);

  // The same within one turn: a good edit, a pass, a broken edit, then "wrap up".
  const fSame = await fixture(t);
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
  assert.equal(fSame.read("value.js"), 'export const value = "BROKEN_SAME_TURN";\n');
  assert.equal(fSame.of("result").at(-1)?.word, "UNCHECKED");
  assert.deepEqual(fSame.of("wrapup.done").at(-1)?.proven.filter((line: string) => line.startsWith("check passed")), []);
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
