// Shell command classification vocabulary. Moved verbatim from tools.ts; no rule changes.
// A check is a shell command that verifies the workspace with a known test, build, lint, typecheck or
// assertion tool rather than reading or changing it. Receipts only record checks, so "VERIFIED" means a real
// verification passed after the last edit — not that `cat`, `ls`, `git status` or `node --version` exited 0.
export const INSPECTION_WORDS = new Set([
  "cat", "head", "tail", "less", "more", "ls", "ll", "la", "dir", "tree", "find", "fd", "pwd",
  "echo", "printf", "true", "false", ":", "sleep", "date", "uname", "whoami", "id", "which",
  "whereis", "type", "command", "env", "printenv", "export", "set", "unset", "shopt", "cd", "pushd",
  "popd", "wc", "stat", "file", "du", "df", "lsblk", "ps", "top", "free", "uptime", "nl", "cut",
  "sort", "uniq", "tr", "column", "clear", "history", "alias", "grep", "egrep", "fgrep", "rg",
  "ag", "ack", "awk", "gawk", "mawk", "sed", "diff", "cmp", "comm", "join", "paste", "fold",
  "fmt", "rev", "tac", "strings", "xxd", "hexdump", "od", "base64", "md5sum", "sha1sum",
  "sha256sum", "realpath", "readlink", "dirname", "basename", "hostname", "locale", "tty",
  "stty", "ulimit", "umask", "wait", "jobs", "bg", "fg", "exit", "return", "break", "continue",
  "eval", "source", ".", "trap", "read", "let", "declare", "local", "typeset", "readonly",
  "getopts", "shift", "readarray", "mapfile",
]);

export const MUTATION_WORDS = new Set([
  "rm", "rmdir", "mv", "cp", "ln", "touch", "mkdir", "chmod", "chown", "chgrp", "dd", "truncate",
  "tee", "install", "patch", "mkfifo", "mknod", "shred", "unlink", "rsync", "scp", "ssh", "zip",
  "unzip", "gzip", "gunzip", "sponge",
]);

export const PACKAGE_MUTATIONS = new Set([
  "install", "i", "ci", "add", "remove", "rm", "uninstall", "update", "up", "upgrade", "publish",
  "link", "unlink", "init", "version",
]);

export const PACKAGE_CHECKS = new Set(["test", "t", "run", "run-script"]);
export const PACKAGE_INSPECTION = new Set([
  "ls", "list", "why", "outdated", "view", "info", "show", "search", "help", "whoami", "login",
  "logout", "owner", "ping", "root", "bin", "prefix", "doctor", "fund", "explain", "config",
  "cache", "team", "token", "profile", "repo", "star", "stars", "bugs", "docs", "home",
]);

export const PACKAGE_FLAG_VALUES = new Set([
  "--prefix", "-C", "--cwd", "--dir", "--filter", "-F", "--workspace", "-w", "--registry",
  "--cache", "--loglevel", "--userconfig", "--config", "--store-dir", "--virtual-store-dir", "-o",
  "--package", "-p",
]);

export const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish"]);
export const INFO_FLAGS = new Set(["--version", "-V", "-version", "--help", "-help", "--usage"]);
export const TEST_RUNNER_EMPTY = new Set(["pytest", "py.test", "vitest", "jest", "mocha", "ava", "tap", "rspec", "rake", "tox", "nox", "playwright"]);
export const VERIFIERS = new Set([
  "rustc", "vitest", "jest", "mocha", "ava", "tap", "playwright", "cypress", "rspec", "rake",
  "phpunit", "dotnet", "mvn", "mvnw", "gradle", "gradlew", "swift", "xcodebuild", "cmake", "ninja",
  "bazel", "bazelisk", "shellcheck", "hadolint", "mypy", "flake8", "clang", "gcc", "g++",
  "clang++", "javac", "zig", "elm", "sbt", "tox", "nox", "pytest", "py.test",
  "golangci-lint", "staticcheck", "clang-format", "rustfmt", "phpcs",
  "psalm", "phpstan", "biome", "eslint", "stylelint",
]);

export const GIT_MUTATIONS = new Set([
  "checkout", "switch", "restore", "reset", "clean", "apply", "am", "merge", "rebase",
  "cherry-pick", "revert", "rm", "mv", "pull", "submodule", "commit", "add", "init", "clone",
  "push", "fetch", "update-index",
]);


export type SegmentVerdict = "verify" | "other" | "mutation";
