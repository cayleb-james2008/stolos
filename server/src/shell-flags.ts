// Shell prefix stripping and argument/flag helpers. Moved verbatim from tools.ts.
import { baseName, tokenizeSegment } from "./shell-parse.ts";
import { PACKAGE_FLAG_VALUES } from "./shell-vocab.ts";

export function stripPrefixes(tokens: string[]): string[] {
  let t = tokens.slice();
  for (let guard = 0; guard < 12; guard++) {
    while (t.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) t.shift();
    const first = t[0] || "";
    if (!first) return [];
    if (first === "then" || first === "do" || first === "else" || first === "{") {
      t.shift();
      continue;
    }
    const firstBase = baseName(first);
    if (first === "!") {
      t.shift();
      continue;
    }
    if (firstBase === "time") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && (/^-[of]$/.test(flag) || flag === "--output" || flag === "--format")) t.shift();
      }
      continue;
    }
    if (firstBase === "nohup" || firstBase === "stdbuf") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && firstBase === "stdbuf" && /^-[oei]$/.test(flag)) t.shift();
      }
      continue;
    }
    if (firstBase === "env") {
      t.shift();
      while (t.length) {
        if (typeof t[0] === "string" && t[0].startsWith("--split-string=")) {
          const split = (t.shift() || "").slice("--split-string=".length);
          if (split) t.unshift(...tokenizeSegment(split));
          continue;
        }
        if (/^-[A-Za-z]*S[A-Za-z]*$/.test(t[0] || "")) {
          t.shift();
          const split = t.shift();
          if (split !== undefined) t.unshift(...tokenizeSegment(split));
          continue;
        }
        if (t[0] === "-S" || t[0] === "--split-string") {
          t.shift();
          const split = t.shift();
          if (split !== undefined) t.unshift(...tokenizeSegment(split));
          continue;
        }
        if (t[0] === "-u" || t[0] === "--unset") {
          t.shift();
          t.shift();
          continue;
        }
        if (t[0].startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) {
          t.shift();
          continue;
        }
        break;
      }
      continue;
    }
    if (firstBase === "timeout") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && (/^-[sk]$/.test(flag) || flag === "--signal" || flag === "--kill-after")) t.shift();
      }
      t.shift();
      continue;
    }
    if (firstBase === "nice") {
      t.shift();
      while (t.length && (t[0].startsWith("-") || /^\+/.test(t[0]))) {
        const flag = t.shift();
        if (flag === "-n") t.shift();
      }
      continue;
    }
    if (firstBase === "sudo" || firstBase === "doas") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && (/^-(?:u|g|h|p|C|D|r|t)$/.test(flag) || ["--user", "--group", "--host", "--prompt", "--close-from", "--chroot"].includes(flag))) t.shift();
      }
      continue;
    }
    if (firstBase === "command") {
      if (t[1] === "-v" || t[1] === "-V") return [];
      t.shift();
      while (t.length && t[0].startsWith("-")) t.shift();
      continue;
    }
    if (firstBase === "exec") {
      t.shift();
      while (t.length && t[0].startsWith("-")) t.shift();
      continue;
    }
    if (firstBase === "xargs") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && (/^-(?:n|P|I|L|d|s|E|a)$/.test(flag) || ["--arg-file", "--eof", "--max-args", "--max-procs", "--max-lines", "--delimiter"].includes(flag))) t.shift();
      }
      continue;
    }
    break;
  }
  return t;
}

export function firstPositional(args: string[], flagValues: Set<string>): string {
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (!a.startsWith("-")) return a;
    if (flagValues.has(a)) i += 2;
    else i += 1;
  }
  return "";
}

export function positionalIndex(tokens: string[], flagValues: Set<string>): number {
  let i = 1;
  while (i < tokens.length) {
    const a = tokens[i];
    if (!a.startsWith("-")) return i;
    if (flagValues.has(a)) i += 2;
    else i += 1;
  }
  return -1;
}

export function targetAfter(tokens: string[], start: number): string[] {
  let i = start;
  while (i < tokens.length) {
    const a = tokens[i];
    if (a === "--") {
      i++;
      continue;
    }
    if (a === "-p" || a === "--package" || a === "--cache") {
      i += 2;
      continue;
    }
    if (a.startsWith("-")) {
      i++;
      continue;
    }
    return tokens.slice(i);
  }
  return [];
}

export function packageSubcommand(tokens: string[]): string {
  const idx = positionalIndex(tokens, PACKAGE_FLAG_VALUES);
  return idx >= 0 ? tokens[idx] : "";
}
