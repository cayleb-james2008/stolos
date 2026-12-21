import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyPermissionTS, evaluatePermission, policyInfo, resolvePolicyPath, serializePolicyRequest } from "../src/policy.ts";
import { classifyDoorTS } from "../src/door.ts";
import type { PermissionOption, PolicyAction } from "../src/types.ts";

const opt = (optionId: string, name: string, kind: string): PermissionOption => ({ optionId, name, kind });
const offered: PermissionOption[] = [
  opt("allow_once", "Allow once", "allow_once"),
  opt("allow_always", "Allow always", "allow_always"),
  opt("reject_once", "Reject", "reject_once"),
  opt("reject_always", "Reject always", "reject_always"),
];

const cases: Array<[string, PermissionOption[], string | null, boolean, boolean]> = [
  ["allow once", offered, "allow_once", true, false],
  ["allow always", offered, "allow_always", true, true],
  ["reject once", offered, "reject_once", false, false],
  ["reject always", offered, "reject_always", false, false],
  ["unknown option", offered, "missing", false, false],
  ["null option", offered, null, false, false],
  ["empty option", offered, "", false, false],
  ["kind allow custom", [opt("x", "Custom", "allow_custom")], "x", true, false],
  ["kind case sensitive", [opt("x", "Allow", "ALLOW_ONCE")], "x", false, false],
  ["kind wins over id", [opt("allow_once", "Allow", "reject_always")], "allow_once", false, false],
  ["kind empty id allow", [opt("allow_me", "Whatever", "")], "allow_me", true, false],
  ["kind empty id allow always name", [opt("allow_me", "Always allow", "")], "allow_me", true, true],
  ["kind empty case-insensitive id", [opt("ALLOW_once", "Allow", "")], "ALLOW_once", true, false],
  ["kind empty leading space label", [opt(" Allow now", "Run", "")], " Allow now", true, false],
  ["kind empty allow + always in name", [opt("allow", "Run ALWAYS", "")], "allow", true, true],
  ["kind empty deny", [opt("deny", "Allow", "")], "deny", false, false],
];

const action = (kind: string, name: string, pathScope: "inside" | "outside" | "none", target: string): PolicyAction => ({
  kind, name, pathScope, target,
});

const doorCases: Array<[string, PolicyAction | null, "reversible" | "one-way" | "read-only", string]> = [
  ["no action legacy", null, "one-way", "The action was not described, so Stolos cannot classify it as reversible."],
  ["edit inside", action("edit", "write_file", "inside", "a.txt"), "reversible", "Edits a workspace file; a snapshot is saved before the write."],
  ["move inside", action("move", "move_file", "inside", "a.txt"), "reversible", "Moves a workspace file; a snapshot is saved first."],
  ["delete inside", action("delete", "delete_file", "inside", "a.txt"), "reversible", "Deletes a workspace file; a snapshot is saved first."],
  ["check shell", action("execute", "shell", "none", "node --test"), "reversible", "Runs a check command; no external effect."],
  ["read shell", action("execute", "shell", "none", "git status"), "read-only", "read-only: git status"],
  ["read shell git diff chain", action("execute", "shell", "none", "git diff --check && git diff -- a.txt"), "read-only", "read-only: git diff"],
  ["read shell pwd stat chain", action("execute", "shell", "none", "pwd; stat ."), "read-only", "read-only: pwd + stat"],
  ["read shell git -C", action("execute", "shell", "none", 'git -C "$PWD" status --short; git -C "$PWD" log -1 --oneline'), "read-only", "read-only: git status + git log"],
  ["read shell find", action("execute", "shell", "none", "find . -name '*.ts' -print"), "read-only", "read-only: find"],
  ["read shell git branch list", action("execute", "shell", "none", "git branch --list"), "read-only", "read-only: git branch --list"],
  ["read shell node version", action("execute", "shell", "none", "node --version"), "read-only", "read-only: node --version"],
  ["read shell ls flags", action("execute", "shell", "none", "ls -la"), "read-only", "read-only: ls"],
  ["read shell cat file", action("execute", "shell", "none", "cat README.md"), "read-only", "read-only: cat"],
  ["read shell head", action("execute", "shell", "none", "head -n 5 README.md"), "read-only", "read-only: head"],
  ["read shell tail", action("execute", "shell", "none", "tail -20 README.md"), "read-only", "read-only: tail"],
  ["read shell wc", action("execute", "shell", "none", "wc -l README.md"), "read-only", "read-only: wc"],
  ["read shell grep", action("execute", "shell", "none", "grep -rn foo src"), "read-only", "read-only: grep"],
  ["read shell rg", action("execute", "shell", "none", "rg foo src"), "read-only", "read-only: rg"],
  ["read shell stat format", action("execute", "shell", "none", "stat -c %s README.md"), "read-only", "read-only: stat"],
  ["read shell npm ls", action("execute", "shell", "none", "npm ls --depth=0"), "read-only", "read-only: npm ls"],
  ["read shell cd chain", action("execute", "shell", "none", "cd . && pwd && ls"), "read-only", "read-only: cd + pwd + ls"],
  ["read shell subshell", action("execute", "shell", "none", "(pwd && git status)"), "read-only", "read-only: pwd + git status"],
  ["read shell grouped cd", action("execute", "shell", "none", "(cd web && pwd && cat README.md)"), "read-only", "read-only: cd + pwd + cat"],
  ["check shell composite", action("execute", "shell", "none", "pwd && git status && npm test"), "reversible", "Runs a check command; no external effect."],
  ["check shell cd chain", action("execute", "shell", "none", "cd web && npm test"), "reversible", "Runs a check command; no external effect."],
  ["check shell grouped", action("execute", "shell", "none", "(pwd && npm run typecheck)"), "reversible", "Runs a check command; no external effect."],
  ["cd outside chain", action("execute", "shell", "none", "cd .. && ls"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["cd alone", action("execute", "shell", "none", "cd sub"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["glued subshell", action("execute", "shell", "none", "(pwd)(git status)"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["or chain check", action("execute", "shell", "none", "pwd && npm test || true"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["wrapper check", action("execute", "shell", "none", "bash -c 'npm test'"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["sudo check", action("execute", "shell", "none", "sudo npm test"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["make deploy chain", action("execute", "shell", "none", "make deploy && npm test"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["install chain", action("execute", "shell", "none", "npm install && npm test"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["redirection check chain", action("execute", "shell", "none", "echo hi > out.txt && npm test"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["network check chain", action("execute", "shell", "none", "curl https://example.com && npm test"), "one-way", "Sends data to an external service or message; external state cannot be undone."],
  ["unsafe check flag", action("execute", "shell", "none", "npm test -- --inspect"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["unsafe check flag prefix", action("execute", "shell", "none", "npm test --prefix /tmp"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["unsafe check flag outputx", action("execute", "shell", "none", "npm test --outputx foo"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["unsafe check flag evaluate", action("execute", "shell", "none", "npm test --evaluate x"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["uppercase composite check", action("execute", "shell", "none", "pwd && NPM TEST"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["read tool", action("read", "read_file", "inside", "a.txt"), "one-way", "Read-only action; approve it one at a time because it is not an edit or check."],
  ["read shell outside path", action("execute", "shell", "none", "cat /etc/passwd"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["git diff output flag", action("execute", "shell", "none", "git diff --output=/tmp/x"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["rg pre flag", action("execute", "shell", "none", "rg --pre ./evil.sh foo"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["newline shell", action("execute", "shell", "none", "git status\necho hi"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["redirection shell", action("execute", "shell", "none", "echo hi > f"), "reversible", "Writes files inside the workspace; turn undo saves a snapshot first."],
  ["outside redirection shell", action("execute", "shell", "none", "printf hi > ../outside.txt"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["package install redirect", action("execute", "shell", "none", "npm install > log.txt"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["git history redirect", action("execute", "shell", "none", "git commit -m x > out.txt"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["network redirect", action("execute", "shell", "none", "curl https://example.com > out.txt"), "one-way", "Sends data to an external service or message; external state cannot be undone."],
  ["find delete", action("execute", "shell", "none", "find . -delete"), "one-way", "Shell delete cannot be undone automatically and may target files outside the workspace."],
  ["find exec", action("execute", "shell", "none", "find . -exec x"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["bash c", action("execute", "shell", "none", "bash -c 'ls'"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["xargs", action("execute", "shell", "none", "xargs echo"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["sudo", action("execute", "shell", "none", "sudo ls"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["env prefix", action("execute", "shell", "none", "env ls"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["command substitution", action("execute", "shell", "none", "echo $(ls)"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["pipe to unknown", action("execute", "shell", "none", "pwd | python3 mystery.py"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["git branch write", action("execute", "shell", "none", "git branch new"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["git diff ext", action("execute", "shell", "none", "git diff --ext-diff"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["cat outside path", action("execute", "shell", "none", "cat ../outside.txt"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["grep file flag", action("execute", "shell", "none", "grep --file=/etc/passwd ."), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["grep short file flag", action("execute", "shell", "none", "grep -f/etc/passwd ."), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["grep short file flag split", action("execute", "shell", "none", "grep -f /etc/passwd ."), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["rg ignore file", action("execute", "shell", "none", "rg --ignore-file=/etc/passwd foo ."), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["wc files0 from", action("execute", "shell", "none", "wc --files0-from=/etc/passwd"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["tail follow", action("execute", "shell", "none", "tail -f README.md"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["cat stdin", action("execute", "shell", "none", "cat -"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["cat no path", action("execute", "shell", "none", "cat"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["grep no path", action("execute", "shell", "none", "grep foo"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["head no path", action("execute", "shell", "none", "head -n 5"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["find pwd value", action("execute", "shell", "none", "find . -name $PWD"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["find backslash value", action("execute", "shell", "none", "find . -name 'a\\b'"), "one-way", "Read-only shell command; approve it one at a time because it is not an edit or check."],
  ["delete outside", action("delete", "delete_file", "outside", "../outside.txt"), "one-way", "Deletes outside the workspace; it cannot be undone from Stolos."],
  ["delete unknown", action("delete", "delete_file", "none", "x"), "one-way", "Delete target is unknown; cannot confirm it is inside the workspace."],
  ["edit outside", action("edit", "write_file", "outside", "../x"), "one-way", "Changes files outside the workspace; it cannot be undone from Stolos."],
  ["credential target", action("edit", "write_file", "inside", ".env"), "one-way", "Touches credentials; this is a one-way door."],
  ["force push", action("execute", "shell", "none", "git push --force origin main"), "one-way", "Force-pushes or deletes remote refs; the remote state cannot be undone."],
  ["push", action("execute", "shell", "none", "git push origin main"), "one-way", "Pushes commits to a remote; the remote state cannot be undone."],
  ["publish", action("execute", "shell", "none", "npm publish"), "one-way", "Publishes or deploys; this changes an external system."],
  ["external", action("execute", "shell", "none", "curl https://example.com"), "one-way", "Sends data to an external service or message; external state cannot be undone."],
  ["migration", action("execute", "shell", "none", "prisma migrate reset"), "one-way", "Destructive database migration; deleted data cannot be restored."],
  ["shell delete", action("execute", "shell", "none", "rm notes.txt"), "one-way", "Shell delete cannot be undone automatically and may target files outside the workspace."],
  ["unsafe operator", action("execute", "shell", "none", "node --test | tee out.txt"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["unknown shell", action("execute", "shell", "none", "python3 mystery.py"), "one-way", "Shell command cannot be classified as safe and reversible."],
  ["fetch", action("fetch", "web_fetch", "none", "https://example.com"), "one-way", "Uses the network; cannot confirm it is read-only."],
  ["unknown tool", action("mystery", "mystery_tool", "none", "x"), "one-way", "Action type cannot be classified safely."],
];

const expectedPolicy = process.env.FLEET_IDE_RATTLE_POLICY || path.resolve(import.meta.dirname, "../../core/build/fleet-policy");

function fakePolicy(body: string): { root: string; fake: string; tmp: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-policy-fb-"));
  const fake = path.join(root, "fleet-policy");
  fs.writeFileSync(fake, "#!/bin/sh\n" + body);
  fs.chmodSync(fake, 0o755);
  return { root, fake, tmp: path.join(root, "tmp") };
}

function assertPolicyFallback(
  options: PermissionOption[],
  optionId: string | null,
  fake: string,
  tmp: string,
  name: string,
  act: PolicyAction | null = null,
): void {
  const mirror = classifyPermissionTS(options, optionId, act);
  const res = evaluatePermission(options, optionId, { dir: tmp, env: { ...process.env, FLEET_IDE_RATTLE_POLICY: fake }, action: act });
  assert.equal(res.source, "ts", name + " source");
  assert.deepEqual(
    { allowed: res.allowed, always: res.always, doorClass: res.doorClass, doorReason: res.doorReason },
    mirror,
    name + " decision comes from TS mirror",
  );
  assert.equal(res.policyHash, undefined, name + " has no policy hash on fallback");
}

test("policy path resolves beside the project and reports availability", () => {
  assert.equal(resolvePolicyPath({ FLEET_IDE_RATTLE_POLICY: expectedPolicy }), expectedPolicy);
  assert.equal(policyInfo().exists, fs.existsSync(expectedPolicy));
});

test("the built Rattle policy core agrees with the TypeScript mirror on permissions and door classes", { skip: !fs.existsSync(expectedPolicy) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-policy-"));
  try {
    for (const [name, options, optionId, allowed, always] of cases) {
      const mirror = classifyPermissionTS(options, optionId);
      assert.deepEqual(mirror, { allowed, always, doorClass: "one-way", doorReason: doorCases[0][3] }, name + " mirror");
      const res = evaluatePermission(options, optionId, { dir, env: { ...process.env, FLEET_IDE_RATTLE_POLICY: expectedPolicy } });
      assert.equal(res.source, "rattle", name + " source");
      assert.deepEqual(
        { allowed: res.allowed, always: res.always, doorClass: res.doorClass, doorReason: res.doorReason },
        mirror,
        name + " core",
      );
      assert.ok(res.policyHash && res.policyHash.length >= 8, name + " hash");
    }
    for (const [name, act, doorClass, reason] of doorCases) {
      const mirror = classifyPermissionTS(offered, "allow_once", act);
      assert.deepEqual({ allowed: mirror.allowed, always: mirror.always }, { allowed: true, always: false }, name + " mirror allow");
      assert.equal(mirror.doorClass, doorClass, name + " mirror door");
      assert.equal(mirror.doorReason, reason, name + " mirror reason");
      assert.deepEqual(classifyDoorTS(act), { doorClass, doorReason: reason }, name + " door mirror");
      const res = evaluatePermission(offered, "allow_once", {
        dir,
        env: { ...process.env, FLEET_IDE_RATTLE_POLICY: expectedPolicy },
        action: act,
      });
      assert.equal(res.source, "rattle", name + " source");
      assert.deepEqual(
        { allowed: res.allowed, always: res.always, doorClass: res.doorClass, doorReason: res.doorReason },
        mirror,
        name + " core",
      );
      assert.ok(res.policyHash && res.policyHash.length >= 8, name + " hash");
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("policy falls back to the TS mirror with an honest label when the binary is missing or input is invalid", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-policy-fb-"));
  try {
    const missing = evaluatePermission(offered, "allow_always", {
      dir,
      env: { ...process.env, FLEET_IDE_RATTLE_POLICY: path.join(dir, "missing-binary") },
    });
    assert.equal(missing.source, "ts");
    assert.deepEqual({ allowed: missing.allowed, always: missing.always }, { allowed: true, always: true });
    assert.equal(missing.doorClass, "one-way");
    assert.equal(missing.policyHash, undefined);

    assert.equal(serializePolicyRequest([opt("a\tb", "Bad", "allow_once")], "a\tb"), null);
    assert.equal(serializePolicyRequest(Array.from({ length: 65 }, (_, i) => opt("o" + i, "n", "allow_once")), "o0"), null);
    assert.equal(serializePolicyRequest([opt("a", "b", "allow_once")], "a"), "fleet-policy v1\noption\ta\tallow_once\tb\nchoice\ta\n");
    assert.equal(serializePolicyRequest([opt("a", "b", "allow_once")], null), "fleet-policy v1\noption\ta\tallow_once\tb\nnone\n");
    assert.equal(
      serializePolicyRequest([opt("a", "b", "allow_once")], "a", action("edit", "write_file", "inside", "a.txt")),
      "fleet-policy v2\naction\tedit\twrite_file\tinside\ntarget\ta.txt\noption\ta\tallow_once\tb\nchoice\ta\n",
    );

    const weird = [{ optionId: "a\tb", name: "n", kind: "allow_once" }];
    const res = evaluatePermission(weird, "a\tb", { dir, env: { ...process.env, FLEET_IDE_RATTLE_POLICY: expectedPolicy } });
    assert.equal(res.source, "ts", "unencodable field never reaches the binary");
    assert.equal(res.allowed, true);

    const exotic = [{ optionId: "\fallow", name: "n", kind: "" }];
    const exoticRes = evaluatePermission(exotic, "\fallow", { dir, env: { ...process.env, FLEET_IDE_RATTLE_POLICY: expectedPolicy } });
    assert.equal(exoticRes.source, "ts", "exotic leading whitespace uses the JS mirror");
    assert.equal(exoticRes.allowed, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// B13: every failure mode falls back honestly to the TS mirror, never to bogus kernel output.
test("policy timeout falls back to the TS mirror after the 5s bound", { timeout: 15000 }, () => {
  const f = fakePolicy("exec sleep 10\n");
  try {
    const started = Date.now();
    assertPolicyFallback(offered, "reject_once", f.fake, f.tmp, "timeout");
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 4000 && elapsed < 10000, "timeout waited for the existing 5s bound (elapsed " + elapsed + " ms)");
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test("policy non-zero exit falls back to the TS mirror even with valid-looking stdout", () => {
  const f = fakePolicy("echo allow\necho always\necho reversible\necho reason\nexit 1\n");
  try {
    // Mirror rejects reject_once; the fake says allow/always but exits non-zero, so deny must win.
    assertPolicyFallback(offered, "reject_once", f.fake, f.tmp, "non-zero exit");
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test("policy malformed stdout falls back to the TS mirror", () => {
  for (const [name, body] of [
    ["garbage", "echo 'BOGUS garbage'\nexit 0\n"],
    ["missing second line", "echo allow\nexit 0\n"],
    ["missing door class", "echo allow\necho once\nexit 0\n"],
    ["invalid first line", "echo maybe\necho once\necho reversible\necho reason\nexit 0\n"],
    ["invalid second line", "echo deny\necho sometimes\necho reversible\necho reason\nexit 0\n"],
    ["invalid third line", "echo allow\necho once\necho maybe\necho reason\nexit 0\n"],
    ["missing reason", "echo allow\necho once\necho reversible\nexit 0\n"],
  ] as const) {
    const f = fakePolicy(body);
    try {
      // Mirror allows allow_always (true, true); malformed fake output must not leak allow/deny values.
      assertPolicyFallback(offered, "allow_always", f.fake, f.tmp, name);
    } finally {
      fs.rmSync(f.root, { recursive: true, force: true });
    }
  }
});

test("policy malformed request uses the TS mirror and never invokes the binary", () => {
  const f = fakePolicy("echo invoked > \"$(dirname \"$0\")/invoked\"\necho allow\necho always\necho reversible\necho reason\nexit 0\n");
  try {
    const malformed = [{ optionId: "a\tb", name: "Bad", kind: "allow_once" }];
    assertPolicyFallback(malformed, "a\tb", f.fake, f.tmp, "malformed request");
    assert.equal(fs.existsSync(path.join(f.root, "invoked")), false, "malformed request never reaches the binary");
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
