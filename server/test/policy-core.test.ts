import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { classifyPermissionTS, evaluatePermission, policyInfo, resolvePolicyPath, serializePolicyRequest } from "../src/policy.ts";
import type { PermissionOption } from "../src/types.ts";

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

const expectedPolicy = process.env.FLEET_IDE_RATTLE_POLICY || path.resolve(import.meta.dirname, "../../core/build/fleet-policy");

function fakePolicy(body: string): { root: string; fake: string; tmp: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-policy-fb-"));
  const fake = path.join(root, "fleet-policy");
  fs.writeFileSync(fake, "#!/bin/sh\n" + body);
  fs.chmodSync(fake, 0o755);
  return { root, fake, tmp: path.join(root, "tmp") };
}

function assertPolicyFallback(options: PermissionOption[], optionId: string | null, fake: string, tmp: string, name: string): void {
  const mirror = classifyPermissionTS(options, optionId);
  const res = evaluatePermission(options, optionId, { dir: tmp, env: { ...process.env, FLEET_IDE_RATTLE_POLICY: fake } });
  assert.equal(res.source, "ts", name + " source");
  assert.deepEqual({ allowed: res.allowed, always: res.always }, mirror, name + " reason/decision comes from TS mirror");
  assert.equal(res.policyHash, undefined, name + " has no policy hash on fallback");
}

test("policy path resolves beside the project and reports availability", () => {
  assert.equal(resolvePolicyPath({ FLEET_IDE_RATTLE_POLICY: expectedPolicy }), expectedPolicy);
  assert.equal(policyInfo().exists, fs.existsSync(expectedPolicy));
});

test("the built Rattle policy core agrees with the TypeScript mirror on the permission table", { skip: !fs.existsSync(expectedPolicy) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-policy-"));
  try {
    for (const [name, options, optionId, allowed, always] of cases) {
      const mirror = classifyPermissionTS(options, optionId);
      assert.deepEqual(mirror, { allowed, always }, name + " mirror");
      const res = evaluatePermission(options, optionId, { dir, env: { ...process.env, FLEET_IDE_RATTLE_POLICY: expectedPolicy } });
      assert.equal(res.source, "rattle", name + " source");
      assert.deepEqual({ allowed: res.allowed, always: res.always }, { allowed, always }, name + " core");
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
    assert.equal(missing.policyHash, undefined);

    assert.equal(serializePolicyRequest([opt("a\tb", "Bad", "allow_once")], "a\tb"), null);
    assert.equal(serializePolicyRequest(Array.from({ length: 65 }, (_, i) => opt("o" + i, "n", "allow_once")), "o0"), null);
    assert.equal(serializePolicyRequest([opt("a", "b", "allow_once")], "a"), "fleet-policy v1\noption\ta\tallow_once\tb\nchoice\ta\n");
    assert.equal(serializePolicyRequest([opt("a", "b", "allow_once")], null), "fleet-policy v1\noption\ta\tallow_once\tb\nnone\n");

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
  const f = fakePolicy("echo allow\necho always\nexit 1\n");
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
    ["invalid first line", "echo maybe\necho once\nexit 0\n"],
    ["invalid second line", "echo deny\necho sometimes\nexit 0\n"],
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
  const f = fakePolicy("echo invoked > \"$(dirname \"$0\")/invoked\"\necho allow\necho always\nexit 0\n");
  try {
    const malformed = [{ optionId: "a\tb", name: "Bad", kind: "allow_once" }];
    assertPolicyFallback(malformed, "a\tb", f.fake, f.tmp, "malformed request");
    assert.equal(fs.existsSync(path.join(f.root, "invoked")), false, "malformed request never reaches the binary");
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
