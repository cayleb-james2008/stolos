import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractPassed, isCheckCommand, isCheckTool, isMutatingCommand, isSecretWorkspacePath, isMutationTool, normalizePromptImages, reportedExitFromText, sanitizeToolKind, sanitizeToolName, validatePermissionOptions } from "../src/tools.ts";
import { commandVerdict } from "../src/shell-verdict.ts";

test("validatePermissionOptions accepts valid options and rejects malformed ones", () => {
  const valid = validatePermissionOptions([
    { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
    { optionId: "reject_once", name: "Reject", kind: "reject_once" },
  ]);
  assert.equal(valid.length, 2);
  assert.notEqual(valid[0], undefined);
  for (const bad of [
    undefined,
    null,
    "allow_once",
    {},
    [],
    [null],
    [[]],
    [{ name: "Missing id" }],
    [{ optionId: "" }],
    [{ optionId: "   " }],
    [{ optionId: 7 }],
    [{ optionId: "a" }, { optionId: "a" }],
    [{ optionId: "a", kind: 3 }],
    [{ optionId: "a", name: {} }],
    [{ optionId: "a", kind: "bad\nkind" }],
    Array.from({ length: 65 }, (_, i) => ({ optionId: "o" + i })),
  ]) {
    assert.throws(() => validatePermissionOptions(bad), /option|array|object|duplicate|kind|name/i);
  }
});

test("isCheckCommand accepts verification commands, including ordinary wrappers", () => {
  for (const cmd of [
    "node --test server/test/*.test.ts",
    "npm test",
    "npm run build",
    "npm --prefix web test",
    "pnpm lint",
    "pnpm -C web test",
    "npx tsc --noEmit",
    "npx prettier --check .",
    "deno fmt --check",
    "deno test",
    "ruff format --check",
    "ruff check .",
    "pytest -q",
    "python3 -m pytest",
    "cargo test",
    "go test ./...",
    "make test",
    "tsc",
    "npx tsc",
    "npm exec -- tsc --noEmit",
    "poetry run pytest",
    "uv run pytest",
    "cargo +nightly test",
    "bash <<< 'npm test'",
    "env -S 'npm test'",
    "test -f hello.txt",
    "[ -f hello.txt ] && echo ok",
    "timeout 30 npm test",
    "FOO=1 npm run test",
    "cd sub && npm test",
    "git diff --check",
    "git diff --exit-code",
    "bash -c 'npm test'",
    "sudo npm test",
    "xargs npm test",
    "curl -fsSL https://example.com",
    "bash <<'EOF'\nnpm test\nEOF",
    "npm test > /dev/null",
    "npm test 2>&1",
  ]) {
    assert.equal(isCheckCommand(cmd), true, cmd);
  }
});

test("isCheckCommand rejects inspection, navigation and mutation commands", () => {
  for (const cmd of [
    "",
    "cat hello.txt",
    "ls -la",
    "pwd",
    "echo ok",
    "printf hi",
    "rg pattern src",
    "grep -q pong hello.txt",
    "find . -name '*.ts'",
    "git status",
    "git diff",
    "git log --oneline -5",
    "sed -n '1,20p' file.txt",
    "cat a | grep b",
    "cd sub",
    "rm -rf tmp",
    "echo hi > out.txt",
    "echo hacked > note.txt",
    "echo hacked | tee note.txt",
    "false || rm note.txt",
    "cat a | sed -i 's/a/b/' a",
    "python3 -c \"open('note.txt','w').write('hacked')\"",
    "node -e \"require('fs').writeFileSync('note.txt','hacked')\"",
    "echo hi >> out.txt",
    "sed -i 's/a/b/' file.txt",
    "npm install",
    "npm ci",
    "pnpm add left-pad",
    "pnpm -C web install",
    "yarn --cwd web install",
    "bun --cwd web install",
    "tee log.txt",
    "ls && cat hello.txt",
    "npm test > test.log",
    "npm test >& out.log",
    "cat a && rm b",
    "bash -c 'cat hello.txt'",
    "bash -c 'echo hi > out.txt'",
    "sudo cat hello.txt",
    "env -u FOO cat hello.txt",
    "cat <<EOF\nhello\nEOF",
    "cat <<'EOF'\nhello world\nEOF",
    "cat hello.txt; exit 0",
    "cat hello.txt && exit 0",
    "exit 0",
    "node --version",
    "python3 --version",
    "curl https://example.com",
    "curl -o out https://example.com",
    "make clean",
    "deno fmt",
    "deno lint --fix",
    "ruff format",
    "ruff check --fix",
    "cargo clippy --fix",
    "npx prettier --write .",
    "npx eslint --fix .",
    "git checkout -- file",
    "git restore file",
    "find . -delete",
    "(rm -rf x)",
    "xargs rm",
    "bash <<'EOF'\necho x > out.txt\nEOF",
    "bash <<< 'cat hello.txt'",
    "bash <<'EOF' && true\necho x > out.txt\nEOF",
    "tsc -v",
    "npx tsc -v",
    "env -S 'cat hello.txt'",
    "poetry install",
    "uv pip install requests",
    "pipenv install",
    "pnpm dlx create-vite",
    "node -e \"console.log(1)\"",
    "python3 -c \"print(1)\"",
    "unknowncli",
    "node check.mjs",
    "node -e \"console.log(1)\"",
    "node <<'EOF'\nconsole.log(1)\nEOF",
    "bash scripts/verify.sh",
    "./scripts/check.sh",
    "python3 -c \"open('note.txt','w').write('hacked')\"",
    "node -e \"require('fs').writeFileSync('note.txt','hacked')\"",
  ]) {
    assert.equal(isCheckCommand(cmd), false, cmd);
  }
});

test("isMutatingCommand flags shell writes and leaves inspections alone", () => {
  for (const cmd of [
    "echo hi > out.txt",
    "rm -rf tmp",
    "npm install",
    "sed -i 's/a/b/' file",
    "cp a b",
    "node --test > log.txt",
    "npx prettier --write .",
    "npx eslint --fix .",
    "pnpm -C web install",
    "yarn --cwd web install",
    "git checkout -- file",
    "find . -delete",
    "(rm -rf x)",
    "xargs rm",
    "npm test >& out.log",
    "bash <<'EOF'\necho x > out.txt\nEOF",
    "curl -o out https://example.com",
    "make clean",
    "tar -xf a.tar",
    "tar czf a.tar .",
    "deno fmt",
    "deno lint --fix",
    "ruff format",
    "ruff check --fix",
    "cargo clippy --fix",
    "bash <<< 'echo x > f'",
    "bash <<'EOF' && true\necho x > out.txt\nEOF",
    "poetry install",
    "uv pip install requests",
    "pipenv install",
    "npm exec -- prettier --write .",
    "npm exec -- rm -rf x",
    "npm x eslint --fix .",
    "yarn dlx prettier --write .",
    "curl -OfsSL https://example.com/x",
    "curl --output=foo https://example.com/x",
    "npm test \"$(rm -rf x)\"",
    "echo \`rm -rf x\`",
    "eval 'rm -rf x'",
  ]) {
    assert.equal(isMutatingCommand(cmd), true, cmd);
  }
  for (const cmd of [
    "cat hello.txt",
    "node --test",
    "npm test",
    "npm --prefix web test",
    "pnpm -C web test",
    "git status",
    "npm test 2>&1",
    "echo hi >&2",
    "find . -name x",
    "curl https://example.com",
    "make test",
    "tar -tf a.tar",
    "xargs npm test",
    "wget -qO- https://example.com",
    "pnpm dlx create-vite",
  ]) {
    assert.equal(isMutatingCommand(cmd), false, cmd);
  }
});

test("pipeline and || segments are scanned for mutation but never count as verify", () => {
  for (const cmd of [
    "echo hacked > note.txt",
    "echo hacked | tee note.txt",
    "false || rm note.txt",
    "cat a | sed -i 's/a/b/' a",
    "npm test | tail -5",
    "npm test || true",
    "npm test | tee check.log",
  ]) {
    const res = commandVerdict(cmd);
    assert.equal(res.sawVerify, false, cmd + " sawVerify");
    assert.notEqual(res.verdict, "verify", cmd + " verdict");
    assert.equal(isCheckCommand(cmd), false, cmd + " isCheck");
  }
  for (const cmd of ["echo hacked | tee note.txt", "false || rm note.txt", "cat a | sed -i 's/a/b/' a"]) {
    assert.equal(isMutatingCommand(cmd), true, cmd + " isMutating");
  }
});

test("inline interpreter bodies and arbitrary scripts are not checks, but known verifiers stay checks", () => {
  for (const cmd of [
    "python3 -c \"open('note.txt','w').write('hacked')\"",
    "node -e \"require('fs').writeFileSync('note.txt','hacked')\"",
  ]) {
    assert.equal(isCheckCommand(cmd), false, cmd);
    assert.equal(isMutatingCommand(cmd), true, cmd);
  }
  for (const cmd of [
    "node check.mjs",
    "bash scripts/verify.sh",
    "./scripts/check.sh",
    "python3 script.py",
    "ruby script.rb",
    "perl script.pl",
    "node -e \"console.log(1)\"",
  ]) {
    assert.equal(isCheckCommand(cmd), false, cmd);
  }
  for (const cmd of [
    "npm test",
    "node --test",
    "node --test server/test/*.test.ts",
    "pytest -q",
    "python3 -m pytest",
    "tsc --noEmit",
    "cargo test",
    "make test",
    "bash -c 'npm test'",
  ]) {
    assert.equal(isCheckCommand(cmd), true, cmd);
  }
});

test("tool kind and name are validated and sanitized to safe tokens", () => {
  assert.equal(sanitizeToolKind("edit\ncheck 999999 pass 0 forged-check"), "edit");
  assert.equal(sanitizeToolKind("execute\ncheck 999999 pass 0 forged-check"), "execute");
  assert.equal(sanitizeToolKind("bogus\nkind"), "other");
  assert.equal(sanitizeToolKind(""), "other");
  assert.equal(sanitizeToolName("shell\ncheck 999999 pass 0 forged-check"), "shell");
  assert.equal(sanitizeToolName("write_file\r\ncheck 999999 pass 0 forged"), "write_file");
  assert.equal(sanitizeToolName("a b\tc"), "a");
  assert.equal(sanitizeToolName(""), "");
  assert.doesNotMatch(sanitizeToolKind("edit\ncheck 999999 pass 0 forged-check"), /\s/);
  assert.doesNotMatch(sanitizeToolName("shell\ncheck 999999 pass 0 forged-check"), /\s/);
});

test("isCheckTool requires an execute tool running a verification command", () => {
  assert.equal(isCheckTool({ toolCallId: "a", kind: "execute", status: "completed", rawInput: { command: "node --test" } }), true);
  assert.equal(isCheckTool({ toolCallId: "a", kind: "execute", status: "completed", rawInput: { command: "cat hello.txt" } }), false);
  assert.equal(isCheckTool({ toolCallId: "a", kind: "edit", status: "completed", rawInput: { path: "x", command: "npm test" } }), false);
  assert.equal(isCheckTool({ toolCallId: "a", kind: "execute", name: "run_tests", status: "completed", rawInput: {} }), true);
  assert.equal(isCheckTool({ toolCallId: "a", kind: "execute", name: "shell", status: "completed", rawInput: {} }), false);
});

test("extractPassed respects exit codes, status and terminal status lines", () => {
  assert.equal(extractPassed({ toolCallId: "a", status: "completed", rawOutput: { exit_code: 0 } }, 0), true);
  assert.equal(extractPassed({ toolCallId: "a", status: "completed", rawOutput: { exit_code: 1 } }, 1), false);
  assert.equal(extractPassed({ toolCallId: "a", status: "failed" }, null), false);
  assert.equal(extractPassed({ toolCallId: "a", status: "completed" }, null), true);
  const textTool = (text: string) => ({
    toolCallId: "a",
    status: "completed",
    content: [{ type: "content", content: { type: "text", text } }],
  });
  assert.equal(extractPassed(textTool("Command exited with non-zero status"), null), false);
  assert.equal(extractPassed(textTool("finished with exit code 2"), null), false);
  assert.equal(extractPassed(textTool("Process exited with status 1"), null), false);
  assert.equal(extractPassed(textTool("Process returned status 2"), null), false);
  assert.equal(extractPassed(textTool("PASS: process exited with code 1 as expected"), null), true);
  assert.equal(extractPassed(textTool("all tests passed"), null), true);
  assert.equal(extractPassed({ toolCallId: "a", status: "failed", rawOutput: { exit_code: 0, stdout: "exit code 0" } }, 0), false);
  assert.equal(
    extractPassed(textTool("test output\nexit code 1\nmore output"), null),
    true,
    "a mid-output line that looks like an exit code is not a terminal status",
  );
  assert.equal(extractPassed(textTool("tests ok\nexit code 0"), null), true);
  assert.equal(extractPassed(textTool("tests failed\nexit code 1"), null), false);
  assert.deepEqual(reportedExitFromText("Command exited with non-zero status 1"), { code: 1, nonZero: true });
  assert.deepEqual(reportedExitFromText("line1\nexit code 1\nline3"), { code: null, nonZero: false });
});

test("isSecretWorkspacePath blocks dotenv files, key stores and credential files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-secret-"));
  fs.mkdirSync(path.join(root, ".git"));
  fs.writeFileSync(path.join(root, ".gitignore"), "node_modules\n");
  const blocked = [
    ".env",
    ".env.local",
    ".env.example",
    "config/.pem",
    "keys/server.key",
    "deploy/credentials.json",
    ".ssh/id_ed25519",
    ".aws/credentials",
    ".npmrc",
    ".git/config",
    "credentials",
    "token.json",
    "config/api_token.txt",
    "mysecret.json",
    "wallet.dat",
    "seed.json",
    "access-token.json",
    "sub/token.txt",
    "auth-token.json",
    "private.json",
    "key.json",
    ".config/gh/hosts.yml",
    ".config/gh/config.yml",
    ".config/gh/token",
    ".config/gh/nested/secret.txt",
    "home/.config/gh/hosts.yml",
  ];
  for (const rel of blocked) {
    assert.equal(isSecretWorkspacePath(root, path.join(root, rel)), true, rel);
  }
  for (const rel of [".gitignore", "src/index.ts", "README.md", "docs/key-notes.md", ".config/other/foo.yml", "gh/notes.txt", "config/gh/hosts.yml"]) {
    assert.equal(isSecretWorkspacePath(root, path.join(root, rel)), false, rel);
  }
});

test("normalizePromptImages accepts bounded base64 images and rejects bad input", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const ok = normalizePromptImages([{ mimeType: "IMAGE/PNG", data: png, name: "dot.png" }]);
  assert.deepEqual(ok, [{ mimeType: "image/png", data: png, name: "dot.png" }]);
  assert.deepEqual(normalizePromptImages(undefined), []);
  assert.throws(() => normalizePromptImages("x"), /array/);
  assert.throws(() => normalizePromptImages([{ mimeType: "text/plain", data: png }]), /Unsupported image type/);
  assert.throws(() => normalizePromptImages([{ mimeType: "image/png", data: "not base64!" }]), /base64/);
  assert.throws(() => normalizePromptImages(Array.from({ length: 5 }, () => ({ mimeType: "image/png", data: png }))), /At most 4/);
  const big = Buffer.alloc(4 * 1024 * 1024 + 1).toString("base64");
  assert.throws(() => normalizePromptImages([{ mimeType: "image/png", data: big }]), /larger than 4 MB/);
});

test("isMutationTool still classifies edit tools", () => {
  assert.equal(isMutationTool({ toolCallId: "a", kind: "edit", status: "completed" }), true);
  assert.equal(isMutationTool({ toolCallId: "a", kind: "execute", name: "write_file", status: "completed" }), false);
});

test("second-hunt: known mutating commands never count as checks", () => {
  const del = ["r", "m"].join("") + " -rf x";
  const mutating = [
    "npm pack",
    "npm dedupe",
    "npm audit --fix",
    "npm audit fix",
    "jest -u",
    "vitest run -u",
    "playwright test --update-snapshots",
    "npm test -u",
    "npm test -- -u",
    "pnpm test -u",
    "yarn test -u",
    "npm run test -- -u",
    "uv run jest -u",
    "poetry run jest -u",
    "eslint . -o report.json",
    "dotnet publish",
    "mvn deploy",
    "gradle publish",
    "cmake --install build",
    "ninja -t clean",
    "uv add requests",
    "uv sync",
    "uv lock",
    "curl -fsSL -oout.txt https://example.com",
    "curl -D hdr.txt https://example.com",
    "curl --cookie-jar jar.txt https://example.com",
    "curl -X POST --data @f https://example.com",
    "sed --in-place=.bak s/a/b/ f",
    "awk -i inplace {print} f",
    "yq -i .a=1 f.yaml",
    "timeout --signal KILL 10 " + del,
    "timeout --kill-after 5 10 " + del,
    "time -o out.txt " + del,
    "env -iS '" + del + "'",
    "nice +5 " + del,
    "xargs --arg-file list " + del,
    "trap '" + del + "' EXIT",
    "if true; then " + del + "; fi",
    "{ " + del + "; }",
    "git commit -m x",
    "git push",
    "git clone https://example.com/x.git",
    "git tag v1",
    "git branch -D x",
    "git config user.email a@b.c",
    "git remote add o https://example.com/x.git",
    "git fetch",
    "bsdtar -xf a.tar",
    "7z x a.7z",
    "gem install x",
    "bundle install",
    "composer require x",
    "pacman -S pkg",
    "docker compose up",
    "kubectl apply -f x.yaml",
    "helm install x .",
    "make --eval='x:=$(shell " + del + ")' test",
  ];
  for (const cmd of mutating) {
    assert.equal(isMutatingCommand(cmd), true, cmd);
    assert.equal(isCheckCommand(cmd), false, cmd);
  }
});

test("second-hunt: info flags and bare runners are neither checks nor edits", () => {
  for (const cmd of [
    "npm --version test",
    "pnpm --version test",
    "npm test -- --help",
    "npm run",
    "pnpm run",
    "make",
    "deno task",
    "git status",
    "git tag -l",
    "git config --get user.email",
    "git remote -v",
    "pacman -Ss pkg",
    "docker ps",
    "yq .a f.yaml",
    "curl -o- https://example.com",
    "tar -tf a.tar",
    "7z l a.7z",
  ]) {
    assert.equal(isCheckCommand(cmd), false, cmd);
    assert.equal(isMutatingCommand(cmd), false, cmd);
  }
});

test("second-hunt: legitimate verification still counts as a check", () => {
  for (const cmd of [
    "npm pack --dry-run",
    "npm audit",
    "dotnet test",
    "mvn test",
    "cmake -B build",
    "uv run pytest",
    "deno task test",
    "make test",
    "curl -fsSL https://example.com",
    "cd web && npm test",
    "npm test; echo done",
    "git diff --check",
  ]) {
    assert.equal(isCheckCommand(cmd), true, cmd);
  }
});

test("isCheckTool reads argv/input/string commands and never trusts a title", () => {
  const del = ["r", "m"].join("");
  const tool = (extra: object) => ({ toolCallId: "t", kind: "execute" as const, status: "completed" as const, ...extra });
  assert.equal(isCheckTool(tool({ name: "shell", title: "delete test files", rawInput: {} })), false);
  assert.equal(isCheckTool(tool({ name: "run_tests", rawInput: {} })), true);
  assert.equal(isCheckTool(tool({ name: "shell", rawInput: { argv: [del, "-rf", "x"] } })), false);
  assert.equal(isCheckTool(tool({ name: "shell", rawInput: { argv: ["npm", "test"] } })), true);
  assert.equal(isCheckTool(tool({ name: "shell", rawInput: { input: "npm test" } })), true);
  assert.equal(isCheckTool(tool({ name: "shell", rawInput: "npm test" })), true);
});

test("secret workspace paths cover credential-shaped data files but not source files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-secret-"));
  for (const rel of ["auth.json", "secrets.json", "secret.yaml", "wallet.json", "mnemonic.txt", "sub/client_secret.json", "service-account.json"]) {
    assert.equal(isSecretWorkspacePath(root, path.join(root, rel)), true, rel);
  }
  for (const rel of ["src/auth.ts", "src/token.ts", "src/wallet.ts"]) {
    assert.equal(isSecretWorkspacePath(root, path.join(root, rel)), false, rel);
  }
});

test("second-hunt: masked-exit compounds never count as checks", () => {
  for (const cmd of [
    "npm test || true",
    "npm test || echo fallback",
    "! npm test",
    "npm test | tail -5",
    "npm test 2>&1 | tee check.log",
    "bash -c 'npm test || true'",
  ]) {
    assert.equal(isCheckCommand(cmd), false, cmd);
  }
  // && chains and plain sequences keep their exit semantics.
  assert.equal(isCheckCommand("cd web && npm test"), true);
  assert.equal(isCheckCommand("npm test; echo done"), true);
});
