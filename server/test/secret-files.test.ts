import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { findSecretFiles, isSecretFile } from "../src/secret-files.ts";

function scratch(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "names-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("names that are secrets", () => {
  for (const name of [".env", ".env.local", ".env.production", ".ENV", "a/b/.env", "server.pem", "tls.key", "id_rsa", "id_ed25519", "id_ecdsa_sk", "id_rsa_work", ".netrc", ".npmrc", "credentials.json", "service-account.json", "service-account-prod.json"]) {
    assert.equal(isSecretFile(name), true, name);
  }
});

test("names that are not", () => {
  for (const name of [".env.example", ".env.sample", ".env.template", ".env.dist", ".env.local.example", "env", ".envrc", "environment.ts", "id_rsa.pub", "id_ed25519.pub", "id_generator.py", "keys.ts", "package.json", "key"]) {
    assert.equal(isSecretFile(name), false, name);
  }
});

test("the walk finds secrets, skips heavy folders and never follows a linked folder", async (t) => {
  const root = scratch(t);
  const outside = scratch(t);
  const put = (dir: string, name: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), "fake");
  };
  for (const name of [".env", "deep/er/server.pem", "deep/.env.example", "plain.txt"]) put(root, name);
  for (const dir of ["node_modules", ".git", "target", "dist", "build", ".venv", "venv", ".next", "__pycache__"]) put(root, dir + "/.env");
  put(outside, "id_rsa");
  fs.symlinkSync(outside, path.join(root, "linked"));
  fs.symlinkSync("plain.txt", path.join(root, "alias.key"));
  fs.symlinkSync("nowhere", path.join(root, "broken.key"));
  fs.symlinkSync(outside, path.join(root, "folder.pem"));
  const found = (await findSecretFiles(root, 5000)).map((file) => path.relative(root, file)).sort();
  assert.deepEqual(found, [".env", "alias.key", "deep/er/server.pem"]);
});

test("the walk stops at its time budget", async (t) => {
  const root = scratch(t);
  fs.writeFileSync(path.join(root, ".env"), "fake");
  assert.deepEqual(await findSecretFiles(root, 0), []);
  assert.deepEqual(await findSecretFiles(path.join(root, "missing"), 100), []);
});
