import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defaultVaultPath, resolveVaultPath, validateConfiguredVaultPath, vaultFolder, vaultSettings } from "../src/vault-path.ts";

const refused = (pattern: RegExp) => (err: Error & { status?: number }) => err.status === 400 && pattern.test(err.message);

function withVault<T>(run: (vault: string) => T): T {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-vault-")));
  try {
    return run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function withVaultEnv<T>(value: string | undefined, run: () => T): T {
  const prev = process.env.FLEET_IDE_VAULT;
  if (value === undefined) delete process.env.FLEET_IDE_VAULT;
  else process.env.FLEET_IDE_VAULT = value;
  try {
    return run();
  } finally {
    if (prev === undefined) delete process.env.FLEET_IDE_VAULT;
    else process.env.FLEET_IDE_VAULT = prev;
  }
}

test("the saved vault wins over the environment, which wins over the default", () => {
  withVault((saved) => withVault((env) => {
    assert.deepEqual(resolveVaultPath(saved, { FLEET_IDE_VAULT: env }, "/nonexistent-home"), { path: saved, source: "setting" });
    assert.deepEqual(resolveVaultPath("   ", { FLEET_IDE_VAULT: env }, "/nonexistent-home"), { path: env, source: "env" });
    assert.deepEqual(resolveVaultPath(undefined, {}, "/tmp/home-for-default"), { path: "/tmp/home-for-default/Work/vault", source: "default" });
    assert.equal(vaultFolder(saved, { FLEET_IDE_VAULT: env }), saved);
    assert.equal(vaultFolder(undefined, { FLEET_IDE_VAULT: env }), env);
  }));
});

test("vaultSettings reports the effective path, real default and source", () => {
  const expectedHome = os.homedir();
  withVaultEnv(undefined, () => {
    const def = vaultSettings(undefined);
    assert.equal(def.vaultPath, defaultVaultPath(expectedHome));
    assert.equal(def.defaultVaultPath, path.join(expectedHome, "Work", "vault"));
    assert.equal(def.source, "default");
  });
  withVaultEnv("/tmp/env-vault", () => {
    const env = vaultSettings(" ");
    assert.equal(env.vaultPath, "/tmp/env-vault");
    assert.equal(env.source, "env");
  });
  withVaultEnv("/tmp/env-vault", () => {
    const saved = vaultSettings("/tmp/saved-vault");
    assert.equal(saved.vaultPath, "/tmp/saved-vault");
    assert.equal(saved.source, "setting");
  });
});

test("a vault path that is relative, missing, secret, unreadable or a file is refused", () => {
  withVault((base) => {
    assert.throws(() => vaultFolder("relative/vault", {}), refused(/absolute path or start with ~\//));
    const missing = path.join(base, "missing-vault");
    assert.throws(() => vaultFolder(missing, {}), refused(/Vault setting does not exist/));
    assert.throws(() => vaultFolder(undefined, { FLEET_IDE_VAULT: missing }), refused(/FLEET_IDE_VAULT does not exist/));

    const ssh = path.join(base, ".ssh");
    fs.mkdirSync(ssh);
    fs.symlinkSync(ssh, path.join(base, "linked-vault"));
    for (const secret of [ssh, path.join(base, "linked-vault")]) assert.throws(() => vaultFolder(secret, {}), refused(/Secret folders cannot be used as the vault path/));

    const locked = path.join(base, "locked");
    fs.mkdirSync(locked);
    fs.chmodSync(locked, 0o000);
    try {
      assert.throws(() => validateConfiguredVaultPath(locked, "Vault setting"), refused(/not readable/));
    } finally {
      fs.chmodSync(locked, 0o755);
    }

    const file = path.join(base, "vault-file");
    fs.writeFileSync(file, "not a folder\n");
    assert.throws(() => vaultFolder(file, {}), refused(/is not a folder/));
  });
});

test("no default vault is fine, and none is made", () => {
  withVault((home) => {
    assert.equal(vaultFolder(undefined, {}, home), null);
    assert.equal(fs.existsSync(path.join(home, "Work")), false);
    fs.mkdirSync(defaultVaultPath(home), { recursive: true });
    assert.equal(vaultFolder(undefined, {}, home), defaultVaultPath(home));
  });
});
