// Read-only shell allowlist. Keep this list and core/rattle/policy/policy.rt in sync.
// Exact command shapes (no heuristics, no redirection, no unknown flags):
//   pwd | ls | stat | cat | head | tail | wc | grep | rg | printf | echo
//   find (no -delete/-exec/-execdir/-ok/-okdir/-fprint* /-fls/-L)
//   git [-C <workspace path|$PWD>] status | diff | log | show | branch --list
//   node --version | npm ls
// Flags are allowlisted per command; forms that read files by option (for example
// grep -f/--file, rg --ignore-file, wc --files0-from), follow a file or read stdin
// (cat -, tail -f) are not read-only. Every path-taking command needs a workspace path.
// A chain is read-only only when every segment is read-only (; , && , |, grouped subshells).
// `cd <workspace path> && ...` is allowed in a chain when a later segment follows it. Any
// other operator, an unknown shell, an unsafe/write/exec flag, or an outside path is one-way.

const FIND_FLAGS = new Set([
  "-name", "-iname", "-path", "-ipath", "-type", "-maxdepth", "-mindepth", "-not", "-o", "-a", "-and",
  "-or", "-print", "-print0", "-printf", "-regex", "-iregex", "-empty", "-size", "-mtime", "-mmin",
  "-newer", "-perm", "-user", "-group", "-links", "-readable", "-writable", "-executable", "-prune",
  "-quit", "-true", "-false", "-depth", "-noleaf", "-samefile", "-inum", "-xtype", "-wholename",
  "-iwholename", "-lname", "-ilname", "-fstype", "-uid", "-gid", "-context", "-regextype",
]);
const FIND_VALUE_FLAGS = new Set([
  "-name", "-iname", "-path", "-ipath", "-type", "-maxdepth", "-mindepth", "-printf", "-regex",
  "-iregex", "-size", "-mtime", "-mmin", "-newer", "-perm", "-user", "-group", "-links", "-samefile",
  "-inum", "-xtype", "-wholename", "-iwholename", "-lname", "-ilname", "-fstype", "-uid", "-gid",
  "-context", "-regextype",
]);
const FIND_FORBIDDEN = new Set(["-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprint0", "-fprintf", "-fls", "-L", "-follow"]);
const GIT_STATUS = new Set([
  "--short", "-s", "--branch", "-b", "-sb", "--porcelain", "--porcelain=v1", "--porcelain=v2", "--long",
  "--ignored", "--no-renames", "--untracked-files", "--untracked-files=no", "--untracked-files=normal",
  "--untracked-files=all", "-uno", "-unormal", "-uall", "--ignore-submodules", "--no-ahead-behind",
]);
const GIT_SHOW = new Set([
  "--stat", "--oneline", "--decorate", "--no-decorate", "--no-renames", "--name-only", "--name-status",
  "--summary", "--no-ext-diff", "--no-color", "--binary", "--patch", "-p", "-s", "-m", "--raw", "--text",
  "-a", "--first-parent", "--cc", "--abbrev-commit", "--no-abbrev-commit", "--full-index", "--no-patch",
]);
const GIT_LOG = new Set([
  ...GIT_SHOW, "--all", "--graph", "--follow", "--no-merges", "--merges", "--reverse", "--topo-order",
  "--date-order", "--full-history", "--left-right", "--cherry-pick", "--ancestry-path",
]);
const GIT_DIFF = new Set([
  "--check", "--stat", "--shortstat", "--numstat", "--name-only", "--name-status", "--cached", "--staged",
  "--summary", "--no-renames", "--no-ext-diff", "--no-color", "--color", "--word-diff", "--patch", "-p",
  "--ignore-space-change", "--ignore-all-space", "--ignore-blank-lines", "--full-index", "--binary",
  "-w", "--no-index", "--quiet", "--exit-code", "--minimal", "--patience", "--histogram", "--text", "-a",
  "--raw", "--no-patch",
]);

function tokenSafe(t: string): boolean {
  if (/[\x00-\x1f\x7f`]/.test(t)) return false;
  if (t.includes("$(")) return false;
  if (t.includes("$") && t !== "$PWD") return false;
  return true;
}

function safePath(t: string): boolean {
  if (!t || !tokenSafe(t)) return false;
  if (t.startsWith("/") || t.startsWith("~") || t.includes("$") || t.includes("\\")) return false;
  if (/[*?\[\]{}~]/.test(t)) return false;
  if (/(^|\/)\.\.($|\/)/.test(t)) return false;
  return true;
}

/** Metadata/existence probes may name one plain parent-relative path such as ../outside-keep.txt. */
function probePath(t: string): boolean {
  if (!t || !tokenSafe(t)) return false;
  if (t.startsWith("-") || t.startsWith("/") || t.startsWith("~") || t.includes("$") || t.includes("\\")) return false;
  if (/[*?\[\]{}]/.test(t)) return false;
  if (t === ".." || /(^|\/)\.\.($|\/)/.test(t)) {
    if (!t.startsWith("../")) return false;
    const rest = t.slice(3);
    if (!rest || rest.startsWith("/") || /(^|\/)\.\.($|\/)/.test(rest)) return false;
  }
  return true;
}

/** Globs in a printf data argument (for example `printf '%s\n' * .[^.]*`) list names only. */
function printfGlobArg(t: string): boolean {
  if (!t || t.startsWith("-") || t.startsWith("/") || t.startsWith("~") || t.includes("/")) return false;
  if (/[^A-Za-z0-9_.*?\[\]!^+-]/.test(t)) return false;
  return !/(^|\/)\.\.($|\/)/.test(t);
}

function nodeInlineWrites(body: string): boolean {
  const lower = body.toLowerCase();
  if (/(?:writefile|appendfile|createwritestream|truncate|unlink|rename|mkdir|rmdir|chmod|chown|symlink|copyfile|execsync|spawnsync|child_process|subprocess|os\.system|os\.popen|popen\s*\(|shutil|\.rmsync|\.rm\s*\(|\.mv\s*\(|\.cp\s*\(|opensync|fs\.open|\bopen\s*\(|\bexec\s*\(|\bspawn\s*\(|\bfork\s*\(|\beval\s*\(|\bfunction\s*\(|\bremove\s*\(|\bsystem\s*\()/.test(lower)) return true;
  const writes = (lower.match(/\.write\s*\(/g) || []).length;
  const stdoutWrites = (lower.match(/process\.stdout\.write\s*\(/g) || []).length;
  const stderrWrites = (lower.match(/process\.stderr\.write\s*\(/g) || []).length;
  return writes > stdoutWrites + stderrWrites;
}

function nodeInlineCode(args: string[]): string | null {
  if (args.length === 2 && ["-e", "--eval", "-p", "--print"].includes(args[0]) && tokenSafe(args[1])) return args[1];
  if (args.length === 1) {
    for (const flag of ["--eval=", "--print="]) {
      if (args[0].startsWith(flag) && tokenSafe(args[0])) return args[0].slice(flag.length);
    }
  }
  return null;
}

/** find patterns may contain globs; paths and all other arguments still go through safePath. */
function findValueSafe(t: string): boolean {
  if (!t || t.startsWith("-") || t.startsWith("/") || t.startsWith("~")) return false;
  if (/[\x00-\x1f\x7f`\\$]/.test(t)) return false;
  if (/(^|\/)\.\.($|\/)/.test(t)) return false;
  return true;
}

type ArgSpec = {
  short?: string;
  long?: readonly string[];
  valueLong?: readonly string[];
  valueShort?: readonly string[];
  prefix?: readonly string[];
  special?: 1 | 2;
  minPaths?: number;
  needPattern?: boolean;
  pathSafe?: (t: string) => boolean;
};

function shortFlag(t: string, chars: string): boolean {
  if (t.length < 2 || t[0] !== "-" || t[1] === "-") return false;
  for (const c of t.slice(1)) if (!chars.includes(c)) return false;
  return true;
}

function parseArgs(args: string[], spec: ArgSpec, stdin = false): { ok: boolean; paths: number; patternFlag: boolean } {
  const fail = { ok: false, paths: 0, patternFlag: false };
  const pathOk = spec.pathSafe || safePath;
  const shortChars = spec.short || "";
  const longs = new Set(spec.long || []);
  const valueLongs = new Set(spec.valueLong || []);
  const valueShorts = new Set(spec.valueShort || []);
  const prefixes = spec.prefix || [];
  let paths = 0;
  let patternFlag = false;
  let afterDash = false;
  const tokenValue = (t: string | undefined) => t !== undefined && tokenSafe(t) && !t.startsWith("-");
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    if (t === "-") return fail;
    if (!afterDash && t === "--") { afterDash = true; continue; }
    if (!afterDash && t.startsWith("-")) {
      if (!tokenSafe(t)) return fail;
      if (t.startsWith("--")) {
        if (longs.has(t)) continue;
        if (valueLongs.has(t)) {
          if (!tokenValue(args[i + 1])) return fail;
          if (t === "--regexp") patternFlag = true;
          i++;
          continue;
        }
        if (prefixes.some((p) => t.startsWith(p) && t.length > p.length)) {
          if (t.startsWith("--regexp=")) patternFlag = true;
          continue;
        }
        return fail;
      }
      if (valueShorts.has(t)) {
        if (!tokenValue(args[i + 1])) return fail;
        if (t === "-e") patternFlag = true;
        i++;
        continue;
      }
      if (spec.special === 1 && ((t.startsWith("-n") && /^\d+$/.test(t.slice(2))) || (t.startsWith("-c") && /^\d+$/.test(t.slice(2))) || /^-\d+$/.test(t))) continue;
      if (spec.special === 2 && t.length >= 2 && "ABCm".includes(t[1]) && /^\d+$/.test(t.slice(2))) continue;
      if (!shortChars || !shortFlag(t, shortChars)) return fail;
      if (shortChars.includes("e") && t.includes("e")) patternFlag = true;
      continue;
    }
    if (!pathOk(t)) {
      // The first grep/rg positional argument is a pattern, not a path.
      if (spec.needPattern && !patternFlag && paths === 0 && tokenSafe(t)) {
        paths++;
        continue;
      }
      return fail;
    }
    paths++;
  }
  if (paths < (stdin ? 0 : spec.minPaths || 0)) return fail;
  if (spec.needPattern && !patternFlag && paths < (stdin ? 1 : 2)) return fail;
  return { ok: true, paths, patternFlag };
}

function gitArgs(sub: string, args: string[]): string | null {
  if (sub === "status") {
    if (!args.every((t) => GIT_STATUS.has(t) && tokenSafe(t))) return null;
    return "git status";
  }
  if (sub === "diff") {
    const patterned = (t: string) => t === "--" || GIT_DIFF.has(t) || /^--(stat|unified|diff-algorithm|color|word-diff|submodule|ignore-submodules|abbrev|find-renames|find-copies)=/.test(t) || /^-U\d+$/.test(t);
    return args.every((t) => t.startsWith("-") ? patterned(t) && tokenSafe(t) : safePath(t)) ? "git diff" : null;
  }
  if (sub === "log" || sub === "show") {
    const base = sub === "log" ? GIT_LOG : GIT_SHOW;
    const patterned = (t: string) =>
      t === "--" || base.has(t) || /^-\d+$/.test(t) || /^--(date|format|pretty|stat|color|decorate|abbrev|max-count|diff-algorithm|unified|skip|author|grep|since|until|after|before)=/.test(t);
    return args.every((t) => t.startsWith("-") ? patterned(t) && tokenSafe(t) : safePath(t)) ? (sub === "log" ? "git log" : "git show") : null;
  }
  if (sub === "branch") {
    if (args[0] !== "--list") return null;
    return args.slice(1).every((t) => t.startsWith("-") ? (t === "--all" || t === "--remotes" || t === "--no-color") : safePath(t)) ? "git branch --list" : null;
  }
  return null;
}

function gitRule(tokens: string[]): string | null {
  let i = 1;
  while (tokens[i] === "-C") {
    const dir = tokens[i + 1];
    if (dir === undefined) return null;
    if (dir !== "$PWD" && !safePath(dir)) return null;
    i += 2;
  }
  const sub = tokens[i];
  if (!sub || sub.startsWith("-")) return null;
  const args = tokens.slice(i + 1);
  if (sub === "status" || sub === "diff" || sub === "log" || sub === "show" || sub === "branch") return gitArgs(sub, args);
  return null;
}

function findRule(tokens: string[]): string | null {
  if (tokens.length < 2 || tokens[1].startsWith("-") || !safePath(tokens[1])) return null;
  let expectValue = false;
  for (const t of tokens.slice(1)) {
    if (expectValue) {
      if (!findValueSafe(t)) return null;
      expectValue = false;
      continue;
    }
    if (FIND_FORBIDDEN.has(t)) return null;
    if (t.startsWith("-")) {
      if (!FIND_FLAGS.has(t)) return null;
      if (FIND_VALUE_FLAGS.has(t)) expectValue = true;
    } else if (!safePath(t)) {
      return null;
    }
  }
  return expectValue ? null : "find";
}

const LONG = {
  ls: ["--all", "--almost-all", "--human-readable", "--directory", "--recursive", "--reverse", "--classify"],
  diff: ["--brief", "--recursive", "--text", "--ignore-all-space", "--ignore-blank-lines", "--normal"],
  stat: ["--terse", "--dereference"],
  cat: ["--number", "--number-nonblank", "--show-ends", "--show-tabs", "--squeeze-blank", "--show-all", "--show-nonprinting"],
  headTail: ["--quiet", "--silent", "--verbose"],
  wc: ["--lines", "--words", "--bytes", "--chars", "--max-line-length"],
  grep: [
    "--ignore-case", "--line-number", "--recursive", "--dereference-recursive", "--files-with-matches",
    "--files-without-match", "--invert-match", "--word-regexp", "--line-regexp", "--count", "--quiet", "--silent",
    "--no-messages", "--with-filename", "--no-filename", "--fixed-strings", "--extended-regexp", "--basic-regexp",
    "--perl-regexp", "--only-matching", "--line-buffered",
  ],
  rg: [
    "--hidden", "--no-ignore", "--files", "--no-heading", "--heading", "--with-filename", "--no-filename",
    "--line-number", "--ignore-case", "--fixed-strings", "--smart-case", "--count", "--files-with-matches",
    "--invert-match", "--word-regexp", "--only-matching",
  ],
};

function conditionRule(args: string[]): boolean {
  if (!args.length) return false;
  let paths = 0;
  for (const t of args) {
    if (t === "!") continue;
    if (t.startsWith("-")) {
      if (!tokenSafe(t)) return false;
      if (!["-e", "-f", "-d", "-s", "-r", "-w", "-x", "-L", "-h", "-p", "-S", "-b", "-c", "-t", "-nt", "-ot", "-ef", "-z", "-n", "-a", "-o"].includes(t)) return false;
      continue;
    }
    if (!probePath(t)) return false;
    paths++;
  }
  return paths > 0;
}

function segmentRule(tokens: string[], stdin = false): string | null {
  if (!tokens.length || !tokens.every(tokenSafe)) return null;
  if (["if", "then", "elif", "else", "do"].includes(tokens[0])) {
    if (tokens.length === 1) return tokens[0];
    return segmentRule(tokens.slice(1), stdin);
  }
  if (["fi", "done"].includes(tokens[0])) return tokens.length === 1 ? tokens[0] : null;
  const [cmd, ...args] = tokens;
  if (cmd === "pwd") return args.every((t) => t === "-L" || t === "-P") ? "pwd" : null;
  if (cmd === "true") return args.length === 0 ? "true" : null;
  if (cmd === "ls") {
    return parseArgs(args, { short: "laAh1FdRtrSc", long: LONG.ls, prefix: ["--color="] }, stdin).ok ? "ls" : null;
  }
  if (cmd === "diff") {
    return parseArgs(args, {
      short: "uqrNiwbBEa",
      long: LONG.diff,
      valueLong: ["--unified", "--label"],
      valueShort: ["-U", "-L"],
      prefix: ["--unified=", "--label=", "-U"],
      minPaths: 2,
    }, stdin).ok ? "diff" : null;
  }
  if (cmd === "stat") {
    return parseArgs(args, { short: "ftL", valueShort: ["-c"], long: LONG.stat, valueLong: ["--format", "--printf"], prefix: ["--format=", "--printf="], minPaths: 1, pathSafe: probePath }, stdin).ok ? "stat" : null;
  }
  if (cmd === "cat") {
    return parseArgs(args, { short: "nbvETsAe", long: LONG.cat, minPaths: 1 }, stdin).ok ? "cat" : null;
  }
  if (cmd === "head" || cmd === "tail") {
    return parseArgs(args, { short: "qv", valueShort: ["-n", "-c"], long: LONG.headTail, valueLong: ["--lines", "--bytes"], prefix: ["--lines=", "--bytes="], special: 1, minPaths: 1 }, stdin).ok ? cmd : null;
  }
  if (cmd === "wc") {
    return parseArgs(args, { short: "lwcmL", long: LONG.wc, minPaths: 1 }, stdin).ok ? "wc" : null;
  }
  if (cmd === "grep") {
    const ok = parseArgs(args, {
      short: "inrRlLvwxqsHhFEGPoABCme",
      valueShort: ["-e", "-m", "-A", "-B", "-C"],
      long: LONG.grep,
      valueLong: ["--regexp", "--max-count", "--after-context", "--before-context", "--context"],
      prefix: ["--color=", "--include=", "--exclude=", "--exclude-dir=", "--regexp="],
      special: 2,
      minPaths: 1,
      needPattern: true,
    }, stdin).ok;
    return ok ? "grep" : null;
  }
  if (cmd === "rg") {
    const ok = parseArgs(args, {
      short: "nilcvwFSHosN",
      valueShort: ["-e", "-g", "-m", "-A", "-B", "-C"],
      long: LONG.rg,
      valueLong: ["--regexp", "--max-count", "--after-context", "--before-context", "--context", "--glob", "--type", "--type-not"],
      prefix: ["--color=", "--glob=", "--type=", "--type-not=", "--regexp=", "--max-count=", "--after-context=", "--before-context=", "--context="],
      special: 2,
      minPaths: 1,
      needPattern: true,
    }, stdin).ok;
    return ok ? "rg" : null;
  }
  if (cmd === "printf") {
    if (args.length >= 2 && tokenSafe(args[0]) && args[0].includes("%")) {
      if (args.slice(1).every((t) => tokenSafe(t) && (safePath(t) || printfGlobArg(t)))) return "printf";
    }
    return args.every((t) => tokenSafe(t) && !/[*?\[\]{}~]/.test(t)) ? "printf" : null;
  }
  if (cmd === "echo") return args.every((t) => tokenSafe(t) && !/[*?\[\]{}~]/.test(t)) ? "echo" : null;
  if (cmd === "test" || cmd === "[") {
    const body = cmd === "[" && args[args.length - 1] === "]" ? args.slice(0, -1) : cmd === "test" ? args : null;
    return body && conditionRule(body) ? "test" : null;
  }
  if (cmd === "find") return findRule(tokens);
  if (cmd === "git") return gitRule(tokens);
  if (cmd === "node") {
    if (tokens.length === 2 && args[0] === "--version") return "node --version";
    const inline = nodeInlineCode(args);
    return inline !== null && !nodeInlineWrites(inline) ? "node -e" : null;
  }
  if (cmd === "npm") {
    if (args[0] !== "ls") return null;
    const allowed = (t: string) => tokenSafe(t) && (t === "--all" || t === "--json" || t === "--parseable" || t === "--long" || t === "--production" || t === "--silent" || t === "--dev" || t.startsWith("--depth=") || t.startsWith("--omit=") || t.startsWith("--only="));
    return args.slice(1).every((t) => t.startsWith("-") && allowed(t)) ? "npm ls" : null;
  }
  return null;
}

type Chain = { segments: string[][]; ops: string[] };

/** Lex a command into read-only segments and chain operators; null on any unsafe shape, redirection or quote error. */
function lex(command: string): Chain | null {
  if (/[\r\n\t\0]/.test(command)) return null;
  if (command.includes("$(")) return null;
  const segments: string[][] = [];
  const ops: string[] = [];
  const opens: number[] = [];
  let tokens: string[] = [];
  let cur = "";
  let has = false;
  let quote: "'" | '"' | null = null;
  let lastSig: "start" | ";" | "|" | "||" | "&&" | "(" | ")" | "token" = "start";
  const canOpen = (sig: string) => sig === "start" || sig === ";" || sig === "|" || sig === "||" || sig === "&&" || sig === "(";
  const dangling = (sig: string) => sig === "start" || sig === ";" || sig === "|" || sig === "||" || sig === "&&" || sig === "(";
  const endToken = () => {
    if (has) tokens.push(cur);
    cur = "";
    has = false;
  };
  const endSegment = () => {
    endToken();
    if (!tokens.length) return false;
    segments.push(tokens);
    tokens = [];
    return true;
  };
  const addOp = (op: ";" | "|" | "||" | "&&") => {
    if (tokens.length || has) {
      if (!endSegment()) return false;
    } else if (lastSig !== ")") {
      return false;
    }
    ops.push(op);
    lastSig = op;
    return true;
  };
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      if (quote === "'") {
        if (ch === "'") quote = null;
        else { cur += ch; has = true; }
      } else if (ch === '"') {
        quote = null;
      } else if (ch === "\\" && i + 1 < command.length) {
        cur += command[++i]; has = true;
      } else {
        cur += ch; has = true;
      }
      continue;
    }
    if (ch === " ") { endToken(); continue; }
    if (ch === "(") {
      if (tokens.length || has) return null;
      if (!canOpen(lastSig)) return null;
      opens.push(segments.length);
      lastSig = "(";
      continue;
    }
    if (ch === ")") {
      if (!opens.length) return null;
      if (tokens.length || has) { if (!endSegment()) return null; }
      if (!(lastSig === "token" || lastSig === ")")) return null;
      const start = opens.pop()!;
      if (segments.length <= start) return null;
      lastSig = ")";
      continue;
    }
    if (ch === ";") {
      let j = i + 1;
      while (j < command.length && command[j] === " ") j++;
      if (j >= command.length) { i = command.length; continue; }
      if (!addOp(";")) return null;
      continue;
    }
    if (ch === "|") {
      if (command[i + 1] === "&") return null;
      if (command[i + 1] === "|") {
        i++;
        if (!addOp("||")) return null;
        continue;
      }
      if (!addOp("|")) return null;
      continue;
    }
    if (ch === "&") {
      if (command[i + 1] !== "&") return null;
      i++;
      if (!addOp("&&")) return null;
      continue;
    }
    if (ch === ">") {
      if (cur && !/^\d+$/.test(cur)) return null;
      cur = "";
      has = false;
      let j = i + 1;
      if (command[j] === ">" || command[j] === "&") return null;
      while (j < command.length && command[j] === " ") j++;
      let target = "";
      while (j < command.length && !/[\s;|&]/.test(command[j])) target += command[j++];
      if (target !== "/dev/null" && !/^&[12-]$/.test(target)) return null;
      i = j - 1;
      continue;
    }
    if (ch === "<" || ch === "`" || ch === "{" || ch === "}") return null;
    if (lastSig === ")") return null;
    if (ch === "'" || ch === '"') { quote = ch; has = true; lastSig = "token"; continue; }
    if (ch === "\\") {
      if (i + 1 >= command.length) return null;
      cur += command[++i]; has = true; lastSig = "token"; continue;
    }
    cur += ch; has = true; lastSig = "token";
  }
  if (quote || opens.length) return null;
  if (dangling(lastSig)) return null;
  if (tokens.length || has) { if (!endSegment()) return null; }
  if (!segments.length || ops.length !== segments.length - 1) return null;
  return { segments, ops };
}

function cdRule(tokens: string[], i: number, segments: string[][], ops: string[]): boolean {
  if (tokens.length !== 2 || tokens[0] !== "cd" || !tokens.every(tokenSafe)) return false;
  const dir = tokens[1];
  if (dir.startsWith("-") || !safePath(dir)) return false;
  return i < segments.length - 1 && (ops[i] === "&&" || ops[i] === ";");
}

/**
 * Rule labels for an allowlisted read-only chain, or for a chain where every segment is
 * read-only or an existing verifier segment (when checkSegment is given). Null when uncertain.
 */
export function shellChainRule(
  command: string,
  checkSegment?: (tokens: string[]) => boolean,
): { rule: string; check: boolean } | null {
  const chain = lex(String(command || "").trim());
  if (!chain) return null;
  const labels: string[] = [];
  let check = false;
  let pipe = false;
  for (let i = 0; i < chain.segments.length; i++) {
    if (chain.ops[i] === "|") pipe = true;
    const stdin = i > 0 && chain.ops[i - 1] === "|";
    const tokens = chain.segments[i];
    if (cdRule(tokens, i, chain.segments, chain.ops)) {
      if (!labels.includes("cd")) labels.push("cd");
      continue;
    }
    const label = segmentRule(tokens, stdin);
    if (label) {
      if (!labels.includes(label)) labels.push(label);
      continue;
    }
    if (checkSegment && !pipe && tokens.every(tokenSafe) && checkSegment(tokens)) {
      check = true;
      continue;
    }
    return null;
  }
  if (pipe && check) return null;
  if (!labels.length && !check) return null;
  return { rule: labels.length ? labels.join(" + ") : "check", check };
}

/** Rule labels for an allowlisted read-only command chain, or null when uncertain. */
export function readOnlyRule(command: string): string | null {
  const chain = shellChainRule(command);
  return chain && !chain.check ? chain.rule : null;
}
