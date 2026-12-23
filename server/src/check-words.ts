// Is this shell command a check (a test run, type check, lint or build)? Each part of a command line
// is judged by its first real word. Deliberately not a shell parser: a miss only means nothing is
// offered to show or re-run.
import path from "node:path";

/** Words of each command joined by ;, &&, || or a new line. Only the head of a pipeline is kept. */
function parts(command: string): string[][] {
  const text = command.replace(/<<-?\s*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\n|$)/g, "$3");
  const out: string[][] = [];
  let words: string[] = [];
  let word: string | null = null;
  let piped = false;
  const endWord = () => {
    if (word !== null && !piped) words.push(word);
    word = null;
  };
  const endPart = () => {
    endWord();
    if (words.length) out.push(words);
    words = [];
    piped = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== c) end += c === '"' && text[end] === "\\" ? 2 : 1;
      word = (word ?? "") + text.slice(i + 1, end);
      i = end;
    } else if (c === "\\") {
      if (text[i + 1] !== "\n") word = (word ?? "") + (text[i + 1] ?? "");
      i++;
    } else if (c === "#" && word === null) {
      while (i + 1 < text.length && text[i + 1] !== "\n") i++;
    } else if (c === " " || c === "\t") endWord();
    else if (c === ";" || c === "\n" || c === "(" || c === ")" || (c === "&" && text[i - 1] !== ">" && text[i + 1] !== ">")) endPart();
    else if (c === "|") {
      if (text[i + 1] === "|") {
        endPart();
        i++;
      } else {
        endWord();
        piped = true;
      }
    } else word = (word ?? "") + c;
  }
  endPart();
  return out;
}

/** A file with Node's own tests runs them when started directly: calc.test.js, calc-spec.mts. (A pytest file does not.) */
const NODE_TEST = /[._-](test|spec)\.[cm]?[jt]sx?$|^test[._-].*\.[cm]?[jt]sx?$/;
const CHECK_NAME = /^(test|tests|check|verify|lint|typecheck|type-check|build)([:_-].*)?$/;
/** A script of the project's own that says it lints: vault_lint.py, lint.sh. */
const LINT = /(^|[-_.])lint([-_.]|$)/;
/** A script of the project's own that verifies the project: verify.sh, tools/verify.py. */
const VERIFY = /(^|[-_.])verify([-_.]|$)/;
const scriptName = (name = ""): boolean => CHECK_NAME.test(name) && !/[:_-](fix|write|watch|update)\b/.test(name);

/** Runners where the first word that is not an option decides. */
const SUBCOMMANDS: Record<string, string[]> = {
  cargo: ["test", "check", "clippy", "build", "nextest"],
  go: ["test", "vet", "build"],
  deno: ["test", "check", "lint"],
  dotnet: ["test", "build"],
  swift: ["test", "build"],
  zig: ["test", "build"],
  bazel: ["test", "build"],
  mix: ["test"],
  mvn: ["test", "verify"],
  gradle: ["test", "check", "build"],
  gradlew: ["test", "check", "build"],
  playwright: ["test"],
  biome: ["check", "lint", "ci"],
};
const ALWAYS = ["vitest", "jest", "mocha", "ava", "pytest", "tox", "nox", "tsc", "vue-tsc", "eslint", "mypy", "pyright",
  "selene", "luau", "luau-analyze", "shellcheck", "ctest", "rspec", "phpunit"];
/** Words in front of the real command, with how many of their own arguments to skip. */
const WRAPPERS: Record<string, number> = { timeout: 1, nice: 0, time: 0, env: 0, nohup: 0, stdbuf: 0, command: 0, exec: 0, "xvfb-run": 0,
  "!": 0, if: 0, then: 0, while: 0, do: 0 };
/** Options that take a value as the next word, per program. */
const VALUE_FLAGS: Record<string, string[]> = {
  timeout: ["-s", "-k", "--signal", "--kill-after"],
  nice: ["-n"],
  env: ["-u", "-C"],
  npm: ["-C", "-w", "--prefix", "--workspace"],
  pnpm: ["-C", "--dir", "--filter"],
  yarn: ["--cwd"],
  bun: ["--cwd", "--filter"],
  make: ["-C", "-f"],
  just: ["-f"],
  cargo: ["--manifest-path", "--color", "--config"],
  go: ["-C"],
  node: ["-r", "--require", "--import", "--loader", "--env-file", "--test-reporter", "--test-concurrency"],
};

/** Drop leading options (and cargo's +toolchain), with the value of those that take one. */
function skipOptions(words: string[], program: string): string[] {
  const valued = VALUE_FLAGS[program] ?? [];
  let i = 0;
  while (i < words.length && (words[i].startsWith("-") || words[i].startsWith("+"))) i += valued.includes(words[i]) ? 2 : 1;
  return words.slice(i);
}

function isCheck(words: string[], depth: number): boolean {
  let at = 0;
  while (at < words.length && /^[A-Za-z_]\w*=/.test(words[at])) at++;
  const [first, ...rest] = words.slice(at);
  if (first === undefined || depth > 4) return false;
  const name = path.basename(first);
  const next = (list: string[]) => isCheck(list, depth + 1);
  if (Object.hasOwn(WRAPPERS, name)) return next(skipOptions(rest, name).slice(WRAPPERS[name]));
  if (rest.some((w) => w === "--help" || w === "--version")) return false;
  // These repair or accept what they find instead of judging it.
  if (rest.some((w) => /^--(fix|write|update-?snapshots?|snapshot-update)$/i.test(w))) return false;
  const args = skipOptions(rest, name);
  const [sub, ...after] = args;

  if (name === "npx" || name === "bunx") return next(args);
  if ((name === "uv" || name === "poetry" || name === "pipenv") && sub === "run") return next(skipOptions(after, name));
  if (name === "npm" || name === "pnpm" || name === "yarn" || name === "bun") {
    if (sub === "test" || sub === "t") return true;
    if (sub === "run" || sub === "run-script") return scriptName(skipOptions(after, name)[0]);
    if (name === "npm") return sub === "exec" && next(skipOptions(after, name));
    if (sub === "exec" || sub === "x" || sub === "dlx") return next(skipOptions(after, name));
    return scriptName(sub) || next(args);
  }
  if (name === "bash" || name === "sh" || name === "zsh") {
    const flags = rest.slice(0, rest.length - args.length);
    if (flags.some((f) => /^-[a-z]*n[a-z]*$/.test(f))) return true;
    if (flags.some((f) => /^-[a-z]*c$/.test(f))) return parts(sub ?? "").some(next);
    return sub !== undefined && next([sub.includes("/") ? sub : "./" + sub]);
  }
  if (/^(python|python3(\.\d+)?|pypy3?)$/.test(name)) {
    const m = rest.indexOf("-m");
    if (m >= 0) return ["pytest", "unittest", "mypy", "ruff", "pyright"].includes(rest[m + 1]);
    const script = path.basename(sub ?? "");
    return LINT.test(script) || VERIFY.test(script) || (script === "manage.py" && after[0] === "test");
  }
  if (name === "node") {
    // Only options in front of the script are node's own.
    const flags = rest.slice(0, rest.length - args.length);
    const script = path.basename(sub ?? "");
    return flags.includes("--test") || flags.includes("--check") || NODE_TEST.test(script) || LINT.test(script);
  }
  if (name === "make" || name === "gmake" || name === "just") {
    return !rest.includes("-n") && args.some((w) => scriptName(w));
  }
  if (name === "cmake") return rest.includes("--build");
  if (name === "ruff") return sub === "check" || (sub === "format" && (rest.includes("--check") || rest.includes("--diff")));
  if (name === "stylua" || name === "prettier") return rest.includes("--check") || rest.includes("-c");
  if (name === "cargo" && sub === "fmt") return rest.includes("--check");
  if (name === "tsc" && rest.some((w) => ["--init", "--showConfig", "--watch", "-w", "-v", "-h"].includes(w))) return false;
  if (Object.hasOwn(SUBCOMMANDS, name)) return SUBCOMMANDS[name].includes(sub ?? "");
  if (ALWAYS.includes(name)) return true;
  // A project's own runner, such as ./run_tests.sh. A bare "test" is the shell's own builtin.
  return first.includes("/") && (/^((run[-_])?(tests?|check|verify)|test[-_]\w+|\w+[-_](tests?|check|verify))(\.sh)?$/.test(name) || LINT.test(name) || VERIFY.test(name));
}

export function looksLikeCheck(command: string): boolean {
  return parts(command).some((words) => isCheck(words, 0));
}

/** Parts of a chain that only prepare the place a check runs in. */
const SETUP = /^[({\s]*(?:(?:cd|export|source|\.|set|unset|ulimit)\s|(?:[A-Za-z_]\w*=\S*\s*)+$)/;
/** These end well whatever came before them, so the chain's exit code is still the check's. */
const TALK = /^(?:echo|printf|true|:)(?:\s|$)/;

/**
 * Only what checks: `npm test 2>&1 | tail -20` and `rm -r data && npm test` both become `npm test`, because Stolos may
 * run it again by itself. `direct` says the command as it was typed already ended with the check's own exit code.
 * Null when it is no check, or when a failure could stay hidden (`;`, `||`, `&`, a check piped away in the middle).
 */
export function bareCheck(command: string, project: string): { command: string; direct: boolean } | null {
  const text = command.trim().replace(/^cd\s+(\S+)\s*&&\s*/, (cd, dir: string) =>
    path.resolve(project, dir.replace(/^(['"])(.*)\1$/, "$2")) === path.resolve(project) ? "" : cd);
  if (!looksLikeCheck(text)) return null;
  // Quoted text is blanked at the same length, so positions still fit.
  const flat = text
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, (q) => "'" + "x".repeat(q.length - 2) + "'")
    .replace(/\d?>&\d|&>>?/g, (m) => ">".repeat(m.length));
  if (/\|\||;|(^|[^&])&($|[^&])|\n\s*\S/.test(flat)) return null;
  const last = flat.lastIndexOf("&&") + 1;
  if (flat.slice(0, last).includes("|") && looksLikeCheck(text.slice(0, last))) return null;
  const pipe = flat.indexOf("|", last);
  const bare = (pipe < 0 ? text : text.slice(0, pipe)).replace(/\s*2>&1\s*$/, "").trim();
  const parts: string[] = [];
  let from = 0;
  for (const and of flat.slice(0, bare.length).matchAll(/&&/g)) {
    parts.push(bare.slice(from, and.index).trim());
    from = and.index + 2;
  }
  parts.push(bare.slice(from).trim());
  const kept = parts.filter((part) => looksLikeCheck(part) || SETUP.test(part));
  if (!kept.some(looksLikeCheck)) return null;
  // Nothing can be taken out of the middle of a group.
  if (kept.length < parts.length && /[(){}`]/.test(flat)) return null;
  const end = parts.slice(parts.findLastIndex(looksLikeCheck) + 1);
  return { command: kept.join(" && "), direct: pipe < 0 && end.every((part) => TALK.test(part)) };
}
