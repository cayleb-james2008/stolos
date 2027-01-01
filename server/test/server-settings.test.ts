import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { request, boot } from "./server-kit.ts";

test("settings API exposes the vault default, refuses bad paths and stores a valid vault path", async () => {
  const { dir, runs, store, server, port } = await boot();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-settings-api-"));
  const vault = path.join(base, "vault");
  const envVault = path.join(base, "env-vault");
  const ssh = path.join(base, ".ssh");
  fs.mkdirSync(vault);
  fs.mkdirSync(envVault);
  fs.mkdirSync(ssh);
  const previousEnv = process.env.FLEET_IDE_VAULT;
  delete process.env.FLEET_IDE_VAULT;
  const host = "127.0.0.1:" + port;
  const getState = async () => JSON.parse((await request(port, "GET", "/api/state", { headers: { host } })).text);
  const postSettings = (body: unknown) =>
    request(port, "POST", "/api/settings", {
      headers: { host, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const defaultPath = path.join(os.homedir(), "Work", "vault");
  try {
    const initial = await getState();
    assert.equal(initial.settings.defaultVaultPath, defaultPath);
    assert.equal(initial.settings.vaultPath, defaultPath);
    assert.equal(initial.settings.source, "default");

    process.env.FLEET_IDE_VAULT = envVault;
    const fromEnv = await getState();
    assert.equal(fromEnv.settings.vaultPath, envVault);
    assert.equal(fromEnv.settings.source, "env");
    delete process.env.FLEET_IDE_VAULT;

    const invalidBodies: unknown[] = [
      {},
      { vaultPath: 42 },
      { vaultPath: "" },
      { vaultPath: "relative/vault" },
      { vaultPath: ssh },
      { vaultPath: path.join(base, "missing-vault") },
    ];
    for (const body of invalidBodies) {
      const res = await postSettings(body);
      assert.equal(res.status, 400, "refuse " + JSON.stringify(body));
      const parsed = JSON.parse(res.text);
      assert.equal(typeof parsed.error, "string");
      assert.ok(parsed.error.length > 0);
    }
    const unchanged = await getState();
    assert.equal(unchanged.settings.source, "default");
    assert.equal(unchanged.settings.vaultPath, defaultPath);
    assert.equal(store.getVaultPath(), undefined);

    const ok = await postSettings({ vaultPath: vault });
    assert.equal(ok.status, 200);
    assert.deepEqual(JSON.parse(ok.text).settings, { vaultPath: vault, defaultVaultPath: defaultPath, source: "setting", model: null, practice: true, notify: true, intake: true, codeMode: true });
    const after = await getState();
    assert.equal(after.settings.vaultPath, vault);
    assert.equal(after.settings.source, "setting");
    assert.equal(store.getVaultPath(), vault);
    store.saveNow();
    const reloaded = new Store(path.join(dir, "data"));
    reloaded.load();
    assert.equal(reloaded.getVaultPath(), vault, "saved vaultPath persists in state.json");
  } finally {
    if (previousEnv === undefined) delete process.env.FLEET_IDE_VAULT;
    else process.env.FLEET_IDE_VAULT = previousEnv;
    runs.dispose();
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});
