// The documents may only name things that exist: links, files, npm scripts and settings.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const repo = path.resolve(import.meta.dirname, "../..");
const listed = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: repo, encoding: "utf8" });
const files = listed.split("\n").filter((file) => file && fs.existsSync(path.join(repo, file)));
const read = (file: string) => fs.readFileSync(path.join(repo, file), "utf8");
// Old decisions and the changelog describe the code of their day.
const docs = files.filter((file) => file.endsWith(".md") && !/^(CHANGELOG\.md|docs\/adr\/|\.agents\/|\.factory\/)/.test(file));
const scripts = { ...JSON.parse(read("web/package.json")).scripts, ...JSON.parse(read("package.json")).scripts };
const code = files.filter((file) => /^(bin|core|packaging|scripts|server\/src|web\/(src|scripts))\//.test(file)).map(read).join("\n");

/** Built files are named in the documents but are not in git. */
const known = (file: string) => fs.existsSync(path.join(repo, file)) || spawnSync("git", ["check-ignore", "-q", file], { cwd: repo }).status === 0;

function wrong(check: (file: string, text: string) => string[]): string[] {
  return docs.flatMap((file) => check(file, read(file)).map((what) => file + ": " + what));
}

test("links between documents lead somewhere", () => {
  const dead = wrong((file, text) =>
    [...text.matchAll(/\]\((?!https?:|mailto:|#)([^)\s#]+)[^)]*\)/g)].map((m) => m[1]).filter((to) => !fs.existsSync(path.join(repo, path.dirname(file), to))));
  assert.deepEqual(dead, []);
});

test("every npm script, file and setting a document names exists", () => {
  assert.deepEqual(wrong((_, text) => [...text.matchAll(/npm (?:--prefix web )?run ([\w:-]+)/g)].map((m) => m[1]).filter((name) => !(name in scripts))), []);
  assert.deepEqual(wrong((_, text) => [...text.matchAll(/`((?:bin|core|packaging|scripts|server|web|docs)\/[\w./-]*\w)`/g)].map((m) => m[1]).filter((file) => !known(file))), []);
  assert.deepEqual(wrong((_, text) => [...text.matchAll(/\bFLEET_IDE_[A-Z_]+\b/g)].map((m) => m[0]).filter((name) => !code.includes(name))), []);
});
