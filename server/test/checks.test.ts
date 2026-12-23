import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test, type TestContext } from "node:test";
import { boxStatus, type BoxSpec } from "../src/box.ts";
import { looksLikeCheck, projectCheck, runCheck, summarize } from "../src/checks.ts";

// The box hides what is in the home folder, so the tests use an empty one: the same result on any
// machine, and nothing of his is scanned. Node itself may live under the real home, so show it.
const home = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "check-home-"));
process.env.HOME = home;
after(() => fs.rmSync(home, { recursive: true, force: true }));
const nodeInstall = path.dirname(path.dirname(fs.realpathSync(process.execPath)));
const nodeBin = path.dirname(process.execPath);

const status = boxStatus();
const skip = status.ready ? false : "the box cannot start: " + status.missing.join("; ");

function folder(t: TestContext, prefix: string, files: Record<string, string> = {}): string {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return fs.realpathSync(dir);
}

test("commands that are checks", () => {
  const yes = [
    "node --test", "node --test server/test/*.test.ts", "node --check a.js", "node calc.test.js", "node --experimental-strip-types test/calc.spec.ts",
    "npm test", "npm t", "npm run test", "npm run typecheck", "npm run lint", "npm run build", "npm run check", "npm run test:unit",
    "npm --prefix web run build", "pnpm test", "pnpm run lint", "pnpm lint", "pnpm --filter web test", "yarn test", "yarn build", "bun test", "bun run check",
    "vitest", "vitest run", "npx vitest run", "jest --ci", "playwright test", "npx playwright test", "pnpm exec vitest",
    "pytest", "pytest -q tests/test_a.py", "python -m pytest", "python3 -m unittest discover", "python3.14 -m pytest", ".venv/bin/pytest", "uv run pytest",
    "ruff check .", "ruff format --check", "mypy src", "python manage.py test",
    "cargo test", "cargo check", "cargo clippy -- -D warnings", "cargo build --release", "cargo +nightly test",
    "go test ./...", "go vet ./...", "go build ./...", "make test", "make check", "make -C core test",
    "tsc", "tsc --noEmit -p tsconfig.json", "./node_modules/.bin/tsc -p ../tsconfig.json --noEmit", "eslint .", "npx eslint src",
    "luau tests/run.luau", "luau-analyze src", "selene src", "stylua --check .", "shellcheck scripts/*.sh", "bash -n scripts/a.sh",
    "CI=1 npm test", "NODE_ENV=test FOO='a b' node --test", "cd web && npm test", "cd web; tsc", "timeout 60 npm test", "timeout -k 5 60s pytest",
    "nice -n 10 cargo test", "env CI=1 jest", "npm test | tail -20", "npm test 2>&1 | head", "pytest 2>&1 | grep -c FAIL", "node --test > out.log 2>&1",
    "npm test || true", "npm -s test", "npm --silent run lint", "pnpm -w test", "make -s test", "make -k check", "node --import tsx --test",
    "if npm test; then echo ok; fi", "rm -rf dist && npm run build", "bash -c 'cd web && npm test'", "./run_tests.sh", "bash scripts/check.sh",
    "bash tools/verify.sh", "./tools/verify.sh", "python3 tools/verify.py",
    "python3 scripts/vault_lint.py", "node tools/lint.mjs --all", "bash lint.sh", "./scripts/lint-docs",
    "cat <<EOF > a\nhello\nEOF\nnpm test",
  ];
  const no = [
    "cat test.txt", "grep -rn test src", "grep -rn 'npm test' .", "git log --grep=test", "ls tests", "echo build", "echo 'a && npm test'",
    "rm -rf dist && mkdir test", "test -f package.json", "[ -d test ] && ls", "node test.js --test", "node build.js", "npm install", "npm i -D vitest",
    "npm run dev", "npm run lint:fix", "npm run test:watch", "pnpm add jest", "yarn add test", "cargo add test-case", "cargo run", "cargo fmt", "go run main.go",
    "go get testing", "make", "make clean", "make -n test", "tsc --init", "tsc --version", "pytest --help", "ruff format .", "stylua .", "prettier --write .",
    "playwright install", "git commit -m 'fix && npm test'", "vim test.py", "python3 test_notes.py", "pip install pytest", "which tsc", "man shellcheck",
    "cat <<'EOF' > run.sh\nnpm test\nEOF", "ls # npm test", "cat a | pytest_report", "./deploy.sh",
    "python3 scripts/vault_lint.py --fix", "node eslint-config.js", "python3 check_prices.py", "cat scripts/lint.sh",
  ];
  assert.deepEqual(yes.filter((c) => !looksLikeCheck(c)), [], "missed");
  assert.deepEqual(no.filter(looksLikeCheck), [], "false positives");
});

test("the project's own check", (t) => {
  const pkg = (scripts: Record<string, string>) => JSON.stringify({ scripts });
  const rows: [Record<string, string>, string | null][] = [
    [{ "package.json": pkg({ test: "node --test", check: "x", lint: "y" }) }, "npm test"],
    [{ "package.json": pkg({ test: 'echo "Error: no test specified" && exit 1', typecheck: "tsc", lint: "y" }) }, "npm run typecheck"],
    [{ "package.json": pkg({ check: "x" }), "pnpm-lock.yaml": "" }, "pnpm run check"],
    [{ "package.json": pkg({ test: "vitest" }), "yarn.lock": "" }, "yarn test"],
    [{ "package.json": pkg({ test: "vitest" }), "bun.lock": "" }, "bun run test"],
    [{ "package.json": pkg({ dev: "vite" }), "Makefile": "test:\n\ttrue\n" }, "make test"],
    [{ "tests/test_a.py": "import unittest\n" }, "python3 -m unittest discover -s tests"],
    [{ "tests/__init__.py": "", "tests/test_a.py": "import unittest\n" }, "python3 -m unittest discover"],
    [{ "test_a.py": "def test_a(): pass\n" }, "python3 -m pytest -q"],
    [{ "pytest.ini": "[pytest]\n" }, "python3 -m pytest -q"],
    [{ "pyproject.toml": "[project]\nname='x'\n" }, null],
    [{ "Cargo.toml": "[package]\n" }, "cargo test"],
    [{ "go.mod": "module x\n" }, "go test ./..."],
    [{ Makefile: "test := 1\nall:\n" }, null],
    [{ "package.json": "not json" }, null],
    [{}, null],
  ];
  for (const [files, want] of rows) assert.equal(projectCheck(folder(t, "project-", files)), want, JSON.stringify(files));
});

// Cut from real runs on 2026-12-21 (node 26.14, Python 3.14, pytest 9.1, cargo), except jest, vitest
// and go, which were not installed: those follow their documented formats.
const SAMPLES: [string, string, number | null, number | null, string[], string][] = [
  ["node spec", "✔ adds two numbers (0.8ms)\n✖ subtracts wrong (1.0ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\n\n✖ failing tests:\n\ntest at a.test.js:1:108\n✖ subtracts wrong (1.0ms)\n  AssertionError\n", 1, 1, ["subtracts wrong"], "1 of 2 tests failed"],
  ["node tap", "TAP version 13\nok 1 - adds two numbers\nnot ok 2 - subtracts wrong\n  ---\n  ...\n1..2\n# tests 2\n# pass 1\n# fail 1\n", 1, 1, ["subtracts wrong"], "1 of 2 tests failed"],
  ["unittest", "FE.s\n=====\nERROR: test_boom (test_m.T.test_boom)\n-----\nValueError: x\n=====\nFAIL: test_bad (test_m.T.test_bad)\n-----\nRan 4 tests in 0.001s\n\nFAILED (failures=1, errors=1, skipped=1)\n", 1, 2, ["test_boom (test_m.T.test_boom)", "test_bad (test_m.T.test_bad)"], "2 of 3 tests failed"],
  ["unittest ok", "..\n-----\nRan 2 tests in 0.000s\n\nOK\n", 2, 0, [], "2 tests passed"],
  ["pytest -q", "FF.s [100%]\n=== short test summary info ===\nFAILED test_m.py::T::test_bad - AssertionError: 1 != 2\nFAILED test_m.py::T::test_boom - ValueError: x\n2 failed, 1 passed, 1 skipped in 0.20s\n", 1, 2, ["test_m.py::T::test_bad", "test_m.py::T::test_boom"], "2 of 3 tests failed"],
  ["pytest", "test_m.py .\n==================== 1 passed in 0.17s ====================\n", 1, 0, [], "1 test passed"],
  ["cargo", "running 2 tests\ntest tests::works ... ok\ntest tests::breaks ... FAILED\n\ntest result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n\nerror: test failed, to rerun pass `--lib`\n", 1, 1, ["tests::breaks"], "1 of 2 tests failed"],
  ["jest", "  ● math › subtracts\n\nTests:       1 failed, 2 passed, 3 total\nTime:        1 s\n", 2, 1, ["math › subtracts"], "1 of 3 tests failed"],
  ["vitest", "   × subtracts 3ms\n\n Test Files  1 failed (1)\n      Tests  1 failed | 2 passed (3)\n", 2, 1, ["subtracts"], "1 of 3 tests failed"],
  ["go", "--- FAIL: TestSub (0.00s)\nFAIL\nFAIL\texample/m\t0.002s\n", null, 1, ["TestSub"], "1 test failed"],
  ["go ok", "ok  \texample/m\t0.001s\n", null, 0, [], "Tests passed"],
  ["something else", "building\nDone in 2s\n", null, null, [], "Done in 2s"],
  ["nothing", "", null, null, [], "No output"],
];

test("test output is read", () => {
  for (const [name, output, passed, failed, names, line] of SAMPLES) {
    assert.deepEqual(summarize(output), { passed, failed, names, line }, name);
  }
});

function boxed(t: TestContext, files: Record<string, string> = {}): BoxSpec {
  return {
    project: folder(t, "check-project-", files),
    tmp: folder(t, "check-tmp-"),
    env: { PATH: nodeBin + ":/usr/bin:/bin" },
    extraReadOnly: [nodeInstall, path.dirname(nodeBin)].map((dir) => ({ from: dir, to: dir })),
  };
}

/** True while any process on this machine has the marker in its command line. */
function running(marker: string): boolean {
  return fs.readdirSync("/proc").some((pid) => {
    if (!/^\d+$/.test(pid)) return false;
    try {
      return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").includes(marker);
    } catch {
      return false;
    }
  });
}

async function gone(marker: string): Promise<boolean> {
  for (let i = 0; i < 40 && running(marker); i++) await new Promise((done) => setTimeout(done, 50));
  return !running(marker);
}

test("a real failing suite runs in the box and is read", { skip }, async (t) => {
  const box = boxed(t, {
    "package.json": JSON.stringify({ scripts: { test: "node --test" } }),
    "a.test.js": "const {test}=require('node:test');const a=require('node:assert');test('adds',()=>a.equal(2,2));test('wrong',()=>a.equal(1,2));\n",
  });
  let seen = "";
  const run = await runCheck({ box, command: projectCheck(box.project)!, onOutput: (text) => (seen += text) });
  assert.equal(run.exit, 1, run.tail);
  assert.equal(run.timedOut, false);
  assert.deepEqual([run.summary.passed, run.summary.failed, run.summary.names], [1, 1, ["wrong"]], run.tail);
  assert.match(seen, /wrong/);
  assert.ok(run.seconds > 0);
});

test("the shell is bash, not a login shell, inside the box", { skip }, async (t) => {
  const run = await runCheck({ box: boxed(t), command: "shopt -q login_shell && echo login || echo plain; hostname 2>/dev/null || uname -n" });
  assert.equal(run.exit, 0, run.tail);
  assert.match(run.tail, /^plain\nstolos\n/);
});

test("only the last 8 KB is kept, without colour codes", { skip }, async (t) => {
  const run = await runCheck({ box: boxed(t), command: "for i in $(seq 4000); do printf '\\e[31mline %d é\\e[0m\\n' $i; done; echo the end >&2" });
  assert.equal(run.exit, 0);
  assert.ok(Buffer.byteLength(run.tail) <= 8192 && Buffer.byteLength(run.tail) > 8000);
  assert.doesNotMatch(run.tail, /\x1b|\ufffd/);
  assert.match(run.tail, /line 4000 é\n/);
  assert.match(run.tail, /the end/);
});

for (const [name, boxIt] of [["in the box", true], ["without the box", false]] as const) {
  const options = { skip: boxIt ? skip : false };
  const wrap = boxIt ? undefined : (argv: string[]) => ({ command: argv[0], args: argv.slice(1) });
  // A number of seconds nothing else would sleep for, to find these processes again.
  const marker = (n: number) => String(31000 + n + (boxIt ? 0 : 100) + (process.pid % 1000) * 1000);

  test("timeout kills everything, " + name, options, async (t) => {
    const [a, b] = [marker(1), marker(2)];
    let seen = false;
    const look = setTimeout(() => (seen = running(a) && running(b)), 1000);
    t.after(() => clearTimeout(look));
    const run = await runCheck({ box: boxed(t), wrap, command: `sleep ${a} & echo started; sleep ${b}`, timeoutMs: 1500 });
    assert.ok(seen, "the test cannot see the processes it is meant to check");
    assert.deepEqual([run.exit, run.timedOut], [null, true]);
    assert.match(run.tail, /started/);
    assert.ok(run.seconds < 5);
    assert.ok((await gone(a)) && (await gone(b)), "a process was left behind");
  });

  test("abort kills everything, " + name, options, async (t) => {
    const [a, b] = [marker(3), marker(4)];
    const stop = new AbortController();
    const run = await runCheck({
      box: boxed(t),
      wrap,
      command: `sleep ${a} & echo started; sleep ${b}`,
      signal: stop.signal,
      onOutput: () => stop.abort(),
    });
    assert.deepEqual([run.exit, run.timedOut], [null, false]);
    assert.ok((await gone(a)) && (await gone(b)), "a process was left behind");
    const never = await runCheck({ box: boxed(t), wrap, command: "echo ran", signal: stop.signal });
    assert.deepEqual([never.exit, never.tail], [null, ""]);
  });

  test("a background process does not outlive the check, " + name, options, async (t) => {
    const a = marker(5);
    const run = await runCheck({ box: boxed(t), wrap, command: `sleep ${a} & echo done; exit 3` });
    assert.deepEqual([run.exit, run.timedOut], [3, false]);
    assert.ok(run.seconds < 5);
    assert.ok(await gone(a), "a process was left behind");
  });
}
