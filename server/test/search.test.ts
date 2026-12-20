import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { searchWorkspace } from "../src/search.ts";

function fixture() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-search-"));
  const root = path.join(base, "project");
  const outside = path.join(base, "outside");
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "node_modules", "pkg"), { recursive: true });
  fs.mkdirSync(path.join(root, "dist"), { recursive: true });
  fs.mkdirSync(path.join(root, ".hid"), { recursive: true });
  fs.mkdirSync(path.join(root, ".config", "gh"), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(root, ".hid", "secret.txt"), "needle in hidden dir\n");
  fs.writeFileSync(path.join(root, ".config", "gh", "hosts.yml"), "needle oauth_token: gho_example\n");
  fs.symlinkSync(path.join(root, ".hid", "secret.txt"), path.join(root, "visible-hidden.txt"));
  fs.writeFileSync(path.join(root, "README.md"), "hello NEEDLE world\nsecond line\n");
  fs.writeFileSync(path.join(root, "src", "a.ts"), "const needle = 1;\nneedle again\n");
  fs.writeFileSync(path.join(root, ".hidden"), "needle hidden");
  fs.writeFileSync(path.join(root, ".env"), "NEEDLE=secret");
  fs.writeFileSync(path.join(root, "secret.pem"), "needle key");
  fs.symlinkSync(path.join(root, "README.md"), path.join(root, "leaked.pem"));
  fs.writeFileSync(path.join(root, "node_modules", "pkg", "index.js"), "needle dep");
  fs.writeFileSync(path.join(root, "dist", "out.js"), "needle built");
  fs.writeFileSync(path.join(root, "binary.bin"), Buffer.from([0, 1, 2, 110, 101, 101, 100, 108, 101]));
  fs.writeFileSync(path.join(outside, "escape.txt"), "needle outside");
  fs.symlinkSync(path.join(outside, "escape.txt"), path.join(root, "escape.txt"));
  return root;
}

test("searchWorkspace finds matches with line numbers and skips hidden, secret, binary, build and escaping files", async () => {
  const root = fixture();
  const res = await searchWorkspace(root, "needle");
  assert.equal(res.query, "needle");
  assert.equal(res.truncated, false);
  assert.deepEqual(
    res.results.map((r) => r.path + ":" + r.line).sort(),
    ["README.md:1", "src/a.ts:1", "src/a.ts:2"],
  );
  assert.equal(res.results.find((r) => r.path === "README.md")?.text, "hello NEEDLE world");
  assert.equal(res.results.some((r) => r.path.includes(".config/gh")), false, "GitHub CLI secret store is skipped");
  assert.ok(res.scanned >= 2);
});

test("searchWorkspace reports truncation only when something was actually left out", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-search-cap-"));
  const root = path.join(base, "project");
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, "a.txt"), "needle\n");
  const exact = await searchWorkspace(root, "needle", { maxResults: 1 });
  assert.equal(exact.results.length, 1);
  assert.equal(exact.truncated, false);
  fs.writeFileSync(path.join(root, "a.txt"), "needle\nneedle\n");
  const perFile = await searchWorkspace(root, "needle", { maxMatchesPerFile: 1 });
  assert.equal(perFile.results.length, 1);
  assert.equal(perFile.truncated, true);
  for (let i = 0; i < 8; i++) fs.writeFileSync(path.join(root, "empty" + i + ".txt"), "");
  const files = await searchWorkspace(root, "needle", { maxFiles: 3 });
  assert.equal(files.truncated, true);
  const entries = await searchWorkspace(root, "needle", { maxEntries: 4 });
  assert.equal(entries.truncated, true);
});

test("searchWorkspace honors result, per-file and scanned limits", async () => {
  const root = fixture();
  const one = await searchWorkspace(root, "needle", { maxResults: 1 });
  assert.equal(one.results.length, 1);
  assert.equal(one.truncated, true);
  const perFile = await searchWorkspace(root, "needle", { maxMatchesPerFile: 1 });
  assert.equal(perFile.results.filter((r) => r.path === "src/a.ts").length, 1);
  const fileCap = await searchWorkspace(root, "needle", { maxFiles: 1 });
  assert.ok(fileCap.scanned <= 1);
  const big = await searchWorkspace(root, "needle", { maxFileBytes: 5 });
  assert.equal(big.results.length, 0);
  const empty = await searchWorkspace(root, "   ");
  assert.deepEqual(empty.results, []);
});
