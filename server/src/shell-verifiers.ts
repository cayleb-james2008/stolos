// Known-verifier classification helpers. Moved verbatim from tools.ts.
import { firstPositional, targetAfter } from "./shell-flags.ts";
import type { SegmentVerdict } from "./shell-vocab.ts";
import { GIT_MUTATIONS, INFO_FLAGS, TEST_RUNNER_EMPTY, VERIFIERS } from "./shell-vocab.ts";

export function gitVerdict(args: string[]): SegmentVerdict {
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (a === "-C" || a === "-c" || a === "--git-dir" || a === "--work-tree" || a === "--namespace") {
      i += 2;
      continue;
    }
    if (a.startsWith("-")) {
      i++;
      continue;
    }
    break;
  }
  const sub = args[i];
  if (!sub) return "other";
  const rest = args.slice(i + 1);
  if (sub === "diff") return rest.some((a) => a === "--check" || a === "--exit-code") ? "verify" : "other";
  if (sub === "stash") {
    const action = rest.find((a) => !a.startsWith("-")) || "";
    return ["list", "show"].includes(action) ? "other" : "mutation";
  }
  if (sub === "worktree") {
    const act = rest.find((a) => !a.startsWith("-")) || "";
    return ["add", "remove", "move", "prune", "repair", "lock", "unlock"].includes(act) ? "mutation" : "other";
  }
  if (sub === "tag") {
    return rest.some((a) => !a.startsWith("-")) || rest.some((a) => ["-d", "-a", "-f", "-m", "-e"].includes(a) || a.startsWith("--delete")) ? "mutation" : "other";
  }
  if (sub === "branch") {
    return rest.some((a) => !a.startsWith("-")) || rest.some((a) => ["-d", "-D", "-m", "-M", "-c", "-C", "--delete", "--move", "--copy"].includes(a)) ? "mutation" : "other";
  }
  if (sub === "config") {
    if (rest.some((a) => ["--global", "--local", "--file", "--add", "--unset", "--unset-all", "--remove-section", "--rename-section"].includes(a))) return "mutation";
    return rest.filter((a) => !a.startsWith("-")).length >= 2 ? "mutation" : "other";
  }
  if (sub === "remote") {
    const act = rest.find((a) => !a.startsWith("-")) || "";
    return ["add", "remove", "rm", "rename", "set-url", "prune", "update", "set-head"].includes(act) ? "mutation" : "other";
  }
  if (GIT_MUTATIONS.has(sub)) return "mutation";
  return "other";
}

export function asksForInfo(args: string[]): boolean {
  return args.some((a) => INFO_FLAGS.has(a));
}

export function hasSnapshotUpdateFlag(args: string[]): boolean {
  return args.some(
    (a) =>
      a === "-u" ||
      a === "--update" ||
      a === "--updateSnapshot" ||
      a.startsWith("--updateSnapshot=") ||
      a === "--update-snapshots" ||
      a.startsWith("--update-snapshots=") ||
      a === "--updateSnapshotAll",
  );
}

/** Value of an inline-code flag such as node -e/--eval or python -c, if present. */
function inlineCode(args: string[], flags: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    for (const flag of flags) {
      if (arg === flag) return args[i + 1] ?? "";
      if (flag.startsWith("--") && arg.startsWith(flag + "=")) return arg.slice(flag.length + 1);
      if (!flag.startsWith("--") && arg.startsWith(flag) && arg.length > flag.length && !arg.startsWith("--")) {
        return arg.slice(flag.length).replace(/^=/, "");
      }
    }
  }
  return undefined;
}

/** Inline code that can write files or run write-capable commands counts as a mutation, never a check. */
function inlineWrites(body: string): boolean {
  return /(?:open\s*\([^)]*['"](?:[wax]|r\+|w\+|a\+|x\+)['"]|\bwrite(?:File|FileSync|Text|Bytes)?\s*\(|appendFile|createWriteStream|\.write\s*\(|truncate|unlink|remove\s*\(|rename|mkdir|rmdir|chmod|chown|symlink|copyfile|copyFile|execSync|spawnSync|child_process|subprocess|os\.system|os\.popen|system\s*\(|popen\s*\(|shutil|fs\.|\.rmSync|\.rm\s*\(|\.mv\s*\(|\.cp\s*\()/i.test(
    body,
  );
}

function inlineVerdict(body: string): SegmentVerdict {
  return inlineWrites(body) ? "mutation" : "other";
}

export function knownVerifier(base: string, args: string[], depth: number): SegmentVerdict | null {
  if (asksForInfo(args)) return "other";
  const nonFlag = args.filter((a) => !a.startsWith("-"));
  switch (base) {
    case "tsc": {
      if (args.includes("--init")) return "mutation";
      if (args.includes("--showConfig")) return "other";
      if (args.some((a) => a === "--version" || a === "-v" || a === "-V" || a === "--help" || a === "-h" || a === "--all")) return "other";
      return "verify";
    }
    case "poetry":
    case "pipenv": {
      const sub = firstPositional(args, new Set(["-C", "--directory", "--project"]));
      if (!sub) return "other";
      if (sub === "run") {
        const rest = args.slice(args.indexOf("run") + 1);
        return hasSnapshotUpdateFlag(rest) ? "mutation" : "verify";
      }
      if (sub === "check" || sub === "build") return "verify";
      if (["install", "add", "remove", "update", "lock", "sync", "export", "uninstall", "publish", "clean"].includes(sub)) return "mutation";
      return "other";
    }
    case "uv": {
      const sub = firstPositional(args, new Set(["--directory", "--project", "--python", "-p", "--config-file", "--cache-dir"]));
      if (!sub) return "other";
      if (sub === "run") {
        const rest = args.slice(args.indexOf("run") + 1);
        return hasSnapshotUpdateFlag(rest) ? "mutation" : "verify";
      }
      if (sub === "build") return "verify";
      if (sub === "pip") {
        const rest = args.slice(args.indexOf("pip") + 1);
        const act = firstPositional(rest, new Set(["-p", "--python", "--target", "-t", "--prefix", "--cache-dir"]));
        return ["install", "sync", "compile", "uninstall"].includes(act) ? "mutation" : "other";
      }
      if (["sync", "add", "remove", "lock", "init", "venv"].includes(sub)) return "mutation";
      if (["tool", "python", "cache"].includes(sub)) {
        const rest = args.slice(args.indexOf(sub) + 1);
        const act = firstPositional(rest, new Set());
        return ["install", "uninstall", "update", "prune", "clean", "erase", "remove"].includes(act) ? "mutation" : "other";
      }
      return "other";
    }
    case "node":
    case "nodejs": {
      const inline = inlineCode(args, ["-e", "--eval", "-p", "--print"]);
      if (inline !== undefined) return inlineVerdict(inline);
      if (args.length === 0 || args.includes("-v")) return "other";
      return args.some((a) => a === "--test" || a.startsWith("--test=")) ? "verify" : "other";
    }
    case "python":
    case "python3":
    case "pypy":
    case "pypy3": {
      const inline = inlineCode(args, ["-c"]);
      if (inline !== undefined) return inlineVerdict(inline);
      if (args.length === 0 || args.includes("-v")) return "other";
      const mIdx = args.indexOf("-m");
      if (mIdx >= 0) {
        const mod = args[mIdx + 1] || "";
        if (["pytest", "py.test", "unittest", "mypy", "flake8", "tox", "nox"].includes(mod)) return "verify";
        if (mod === "pip") {
          const act = firstPositional(args.slice(mIdx + 2), new Set());
          return ["install", "uninstall"].includes(act) ? "mutation" : "other";
        }
      }
      return "other";
    }
    case "ruby": {
      const inline = inlineCode(args, ["-e"]);
      if (inline !== undefined) return inlineVerdict(inline);
      return "other";
    }
    case "php": {
      const inline = inlineCode(args, ["-r"]);
      if (inline !== undefined) return inlineVerdict(inline);
      return "other";
    }
    case "lua":
    case "luajit": {
      const inline = inlineCode(args, ["-e"]);
      if (inline !== undefined) return inlineVerdict(inline);
      return "other";
    }
    case "elixir": {
      const inline = inlineCode(args, ["-e", "--eval"]);
      if (inline !== undefined) return inlineVerdict(inline);
      return "other";
    }
    case "mix": {
      const sub = firstPositional(args, new Set(["--app", "--env", "--quiet", "-q"]));
      if (sub === "test") return hasSnapshotUpdateFlag(args) ? "mutation" : "verify";
      return "other";
    }
    case "perl": {
      if (args.some((a) => /^-[A-Za-z]*i/.test(a) || a === "--in-place")) return "mutation";
      const inline = inlineCode(args, ["-e", "-E"]);
      if (inline !== undefined) return inlineVerdict(inline);
      return "other";
    }
    case "prettier": {
      if (args.some((a) => a === "--write" || a === "-w")) return "mutation";
      if (args.some((a) => a === "--check" || a === "-c" || a === "--list-different" || a === "-l")) return "verify";
      return "other";
    }
    case "eslint":
    case "stylelint": {
      if (args.includes("--fix")) return "mutation";
      if (args.some((a) => a === "-o" || a === "--output-file" || a.startsWith("--output-file=") || /^-[A-Za-z]*o\S/.test(a))) return "mutation";
      if (args.includes("--print-config")) return "other";
      return nonFlag.length ? "verify" : "other";
    }
    case "biome": {
      if (args.some((a) => a === "--write" || a === "--apply" || a === "--apply-unsafe")) return "mutation";
      const sub = firstPositional(args, new Set());
      if (["check", "ci", "lint"].includes(sub)) return "verify";
      if (sub === "format") return args.includes("--check") ? "verify" : "other";
      return "other";
    }
    case "black": {
      if (args.includes("--check")) return "verify";
      if (args.includes("--diff")) return "other";
      return nonFlag.length ? "mutation" : "other";
    }
    case "isort": {
      if (args.some((a) => a === "--check" || a === "--check-only")) return "verify";
      if (args.includes("--diff")) return "other";
      return nonFlag.length ? "mutation" : "other";
    }
    case "gofmt":
      return args.some((a) => a === "-w") ? "mutation" : "other";
    case "clang-format": {
      if (args.some((a) => a === "-i")) return "mutation";
      if (args.some((a) => a === "--dry-run" || a === "-n")) return "verify";
      return "other";
    }
    case "rustfmt": {
      if (args.includes("--check")) return "verify";
      return nonFlag.length ? "mutation" : "other";
    }
    case "go": {
      const sub = firstPositional(args, new Set(["-C", "-modfile"]));
      if (!sub) return "other";
      if (["test", "build", "vet", "run"].includes(sub)) return "verify";
      if (["clean", "install", "fmt", "generate"].includes(sub)) return "mutation";
      if (sub === "mod") {
        const act = firstPositional(args.slice(args.indexOf("mod") + 1), new Set());
        return ["tidy", "download", "vendor"].includes(act) ? "mutation" : "other";
      }
      return "other";
    }
    case "deno": {
      const sub = firstPositional(args, new Set(["--config", "-c", "--import-map", "--lock", "--env-file", "--cert", "--location", "--ext", "--seed"]));
      if (!sub) return "other";
      if (sub === "fmt") return args.some((a) => a === "--check" || a.startsWith("--check=") || a === "--check-formatting") ? "verify" : "mutation";
      if (sub === "lint") return args.includes("--fix") ? "mutation" : "verify";
      if (sub === "task") {
        const afterTask = args.slice(args.indexOf(sub) + 1);
        return afterTask.some((a) => !a.startsWith("-")) ? "verify" : "other";
      }
      if (["test", "bench", "check", "run", "eval", "doc", "info"].includes(sub)) return "verify";
      if (["install", "add", "remove", "uninstall", "upgrade", "cache", "clean", "compile", "bundle"].includes(sub)) return "mutation";
      return "other";
    }
    case "ruff": {
      const sub = firstPositional(args, new Set(["--config", "--select", "--ignore", "--extend-select", "--extend-ignore", "--target-version", "--line-length", "-o"]));
      if (!sub) return "other";
      if (sub === "format") return args.includes("--check") ? "verify" : "mutation";
      if (sub === "check" || sub === "lint") return args.includes("--fix") || args.includes("--unsafe-fixes") ? "mutation" : "verify";
      if (sub === "rule" || sub === "config" || sub === "linter" || sub === "formatter" || sub === "version") return "other";
      return "verify";
    }
    case "cargo":
    case "cargo-clippy": {
      const cargs = args[0]?.startsWith("+") ? args.slice(1) : args;
      const sub = firstPositional(
        cargs,
        new Set(["--manifest-path", "-p", "--package", "--features", "-F", "--target", "--profile", "-j", "--jobs", "--color", "--config", "-Z", "--bin", "--example", "--test", "--bench", "--message-format"]),
      );
      if (!sub) return "other";
      if (args.includes("--fix")) return "mutation";
      if (["test", "build", "check", "clippy", "bench", "doc"].includes(sub)) return "verify";
      if (sub === "fmt") return args.includes("--check") ? "verify" : "mutation";
      if (["clean", "install", "uninstall", "publish", "add", "remove", "update", "fix", "generate"].includes(sub)) return "mutation";
      return "other";
    }
    case "dotnet": {
      const sub = firstPositional(args, new Set(["--project", "-p", "--solution", "-s", "--verbosity", "-v", "--framework", "-f", "--runtime", "-r", "--configfile"]));
      if (["add", "remove", "publish", "pack", "clean"].includes(sub)) return "mutation";
      return sub ? "verify" : "other";
    }
    case "mvn":
    case "mvnw":
    case "gradle":
    case "gradlew": {
      const sub = firstPositional(args, new Set(["-f", "--file", "-p", "--project-dir", "-s", "--settings"]));
      if (["deploy", "publish", "uploadArchives"].includes(sub)) return "mutation";
      return "verify";
    }
    case "cmake": {
      if (args.includes("--install")) return "mutation";
      return "verify";
    }
    case "ninja": {
      const tIdx = args.indexOf("-t");
      if (tIdx >= 0 && args[tIdx + 1] === "clean") return "mutation";
      return "verify";
    }
    case "jest":
    case "vitest":
    case "playwright":
    case "cypress": {
      if (hasSnapshotUpdateFlag(args)) return "mutation";
      return "verify";
    }
    case "make": {
      const targets = args.filter((a, i) => {
        if (a.startsWith("-")) return false;
        const prev = args[i - 1];
        return !(prev && ["-C", "-f", "-I", "-o", "-W", "--directory", "--file", "--makefile", "--include-dir", "--old-file", "--what-if"].includes(prev));
      });
      const mut = new Set(["clean", "distclean", "mrproper", "mostlyclean", "realclean", "install", "uninstall", "install-strip"]);
      if (targets.some((t) => mut.has(t.toLowerCase()))) return "mutation";
      return targets.length ? "verify" : "other";
    }
    case "just":
    case "task":
    case "mise": {
      if (args.some((a) => a === "--list" || a === "-l" || a === "--summary" || a === "--show")) return "other";
      const target = firstPositional(args, new Set(["-f", "--justfile", "-d", "--working-directory", "--set", "--shell", "--color", "--dotenv-path", "-t", "--output"]));
      if (target && ["clean", "install", "uninstall", "publish", "deploy"].includes(target.toLowerCase())) return "mutation";
      return target ? "verify" : "other";
    }
    default:
      break;
  }
  if (VERIFIERS.has(base)) {
    if (args.length === 0) return TEST_RUNNER_EMPTY.has(base) ? "verify" : "other";
    return "verify";
  }
  return null;
}

export function npxTarget(tokens: string[]): string[] {
  return targetAfter(tokens, 1);
}
