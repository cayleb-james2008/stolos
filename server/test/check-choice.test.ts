// Which command proves a change: the agent's own check without what hides its result, else the project's.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { bareCheck, projectChecks, runCheck } from "../src/checks.ts";
import { missingLine } from "../src/run/proof.ts";

const P = "/home/x/app";

test("what hides a result is taken off, and the exit code only counts as typed without it", () => {
  const rows: [string, string | null, boolean?][] = [
    ["npm test", "npm test", true],
    ["npm test 2>&1", "npm test", true],
    ["npm test 2>&1 | tail -20", "npm test", false],
    ["pytest -q | grep -E 'fail|pass'", "pytest -q", false],
    ["cd /home/x/app && python -m unittest tests.test_a -v 2>&1 | tail -45", "python -m unittest tests.test_a -v", false],
    ["cd '/home/x/app' && npm test", "npm test", true],
    ["cd web && npm test | tail -5", "cd web && npm test", false],
    ["ls tests | wc -l && node --test 2>&1 | tail -3", "node --test", false],
    ["node --test --test-name-pattern 'a | b; c'", "node --test --test-name-pattern 'a | b; c'", true],
    ["npm run lint && npm test", "npm run lint && npm test", true],
    ["npm test | tail -5 && git status", null],
    ["npm test || true", null],
    ["npm test; echo done", null],
    ["npm test > log 2>&1; echo $?", null],
    ["npm test &", null],
    ["npm test\ngit status", null],
    ["git status | head", null],
    ["", null],
  ];
  for (const [typed, command, direct] of rows) assert.deepEqual(bareCheck(typed, P), command === null ? null : { command, direct }, typed);
});

const project = (t: TestContext, files: Record<string, string>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-choice-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
};

test("a project can have more than one check to try, best first", (t) => {
  const unit = "import unittest\n# not pytest\nclass A(unittest.TestCase): pass\n";
  assert.deepEqual(projectChecks(project(t, { "tests/__init__.py": "", "tests/test_a.py": unit })), ["python3 -m unittest discover"]);
  assert.deepEqual(projectChecks(project(t, { "tests/test_a.py": unit, "tests/test_b.py": "import pytest\n" })), ["python3 -m pytest -q", "python3 -m unittest discover -s tests"]);
  assert.deepEqual(projectChecks(project(t, { "tests/test_a.py": "def test_a(): pass\n" })), ["python3 -m pytest -q"]);
  assert.deepEqual(projectChecks(project(t, { "package.json": '{"scripts":{"test":"node --test"}}', "Cargo.toml": "" })), ["npm test", "cargo test"]);
  assert.deepEqual(projectChecks(project(t, { "package.json": "{}", "calc.test.js": 'import test from "node:test";' })), ["node --test"]);
  assert.deepEqual(projectChecks(project(t, { "package.json": "{}", "calc.test.js": 'import { test } from "vitest";' })), []);
  assert.deepEqual(projectChecks(project(t, { "a.txt": "" })), []);
});

test("a check that is not installed is missing, a check that fails is not", async (t) => {
  const dir = project(t, { "a.txt": "" });
  const run = (command: string) => runCheck({ box: { project: dir, tmp: os.tmpdir() }, command, wrap: ([, ...args]) => ({ command: "bash", args }) });
  assert.equal((await run("no-such-runner --all")).missing, true);
  assert.equal((await run("echo '/usr/bin/python3: No module named pytest'; exit 1")).missing, true);
  assert.equal((await run("python3 -m foo_mod -q; echo '/usr/bin/python3: No module named foo_mod' >&2; exit 1")).missing, true);
  assert.equal((await run("bash tools/verify.sh; echo '/usr/bin/python3: No module named foo_mod' >&2; exit 1")).missing, false);
  assert.equal((await run("printf \"Traceback (most recent call last):\\n  File \\\"tools/verify.py\\\", line 3\\n    from PIL import Image\\nModuleNotFoundError: No module named 'PIL'\\n\" >&2; exit 1")).missing, false);
  assert.equal((await run("printf '1\\n2\\n3\\n4\\n5\\n6\\n7\\n8\\ncommand not found\\n'; exit 1")).missing, false);
  assert.equal((await run("printf '=== 1 failed, 2 passed in 0.10s ===\\nNo module named x\\n'; exit 1")).missing, false);
  assert.equal((await run("true")).missing, false);
});

test("only what checks is run again, with what it needs to start", () => {
  const rows: [string, string | null, boolean?][] = [
    ["rm -r data && npm test", "npm test", true],
    ["echo x >> LOG.md && npm test 2>&1 | tail -5", "npm test", false],
    ["npm run typecheck && npm test", "npm run typecheck && npm test", true],
    ["cd web && rm -r dist && npm run build && npm test", "cd web && npm run build && npm test", true],
    [". .venv/bin/activate && CI=1 pytest -q", ". .venv/bin/activate && CI=1 pytest -q", true],
    ["export A='b && c' && npm test", "export A='b && c' && npm test", true],
    ["npm test && echo fine", "npm test", true],
    ["npm test && git commit -am done", "npm test", false],
    ["git stash && npm test && git stash pop", "npm test", false],
    ["(cd web && npm test)", "(cd web && npm test)", true],
    ["(rm -r data && npm test)", null],
    ["npx eslint . --fix", null],
    ["npx eslint . --fix && npm test", "npm test", true],
    ["npx jest --updateSnapshot", null],
  ];
  for (const [typed, command, direct] of rows) assert.deepEqual(bareCheck(typed, P), command === null ? null : { command, direct }, typed);
});

test("the line names the program that is really missing, not the one that looked for it", () => {
  assert.equal(missingLine("npm run typecheck", "> app@1.0.0 typecheck\n> ./node_modules/.bin/tsc --noEmit\n\nsh: line 1: ./node_modules/.bin/tsc: No such file or directory"), "tsc is not installed here");
  assert.equal(missingLine("npm test", "sh: 1: vitest: not found"), "vitest is not installed here");
  assert.equal(missingLine("pytest -q", "bash: line 1: pytest: command not found"), "pytest is not installed here");
  assert.equal(missingLine("./run.sh", "/usr/bin/env: 'ruby': No such file or directory"), "ruby is not installed here");
  assert.equal(missingLine("python -m pytest", "/usr/bin/python: No module named pytest"), "pytest is not installed here");
  assert.equal(missingLine("CI=1 cargo test", ""), "cargo is not installed here");
});
