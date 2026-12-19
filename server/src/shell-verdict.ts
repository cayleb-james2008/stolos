// Shell command verdicts (segment and whole-command). Moved verbatim from tools.ts.
import { baseName, extractEmbeddedCommands, splitShell, tokenizeSegment } from "./shell-parse.ts";
import { firstPositional, packageSubcommand, positionalIndex, stripPrefixes, targetAfter } from "./shell-flags.ts";
import { asksForInfo, gitVerdict, hasSnapshotUpdateFlag, knownVerifier, npxTarget } from "./shell-verifiers.ts";
import { INSPECTION_WORDS, MUTATION_WORDS, PACKAGE_CHECKS, PACKAGE_FLAG_VALUES, PACKAGE_INSPECTION, PACKAGE_MUTATIONS, SHELLS } from "./shell-vocab.ts";
import type { SegmentVerdict } from "./shell-vocab.ts";

export function segmentVerdict(tokens: string[], depth = 0): SegmentVerdict {
  const t = stripPrefixes(tokens);
  if (!t.length) return "other";
  const word = t[0];
  const base = baseName(word);
  const args = t.slice(1);
  if (base === "git") return gitVerdict(args);
  if (SHELLS.has(base)) {
    const cIdx = t.findIndex((a, i) => i > 0 && (a === "-c" || /^-[A-Za-z]*c[A-Za-z]*$/.test(a)));
    if (cIdx >= 0 && t[cIdx + 1] !== undefined) {
      if (depth > 6) return "other";
      return commandVerdict(t[cIdx + 1], depth + 1).verdict;
    }
    const hereIdx = t.findIndex((a) => a === "<<<");
    if (hereIdx >= 0 && t[hereIdx + 1] !== undefined) {
      if (depth > 6) return "other";
      return commandVerdict(t[hereIdx + 1], depth + 1).verdict;
    }
    if (asksForInfo(args)) return "other";
    const scriptArgs = args.filter((a) => !a.startsWith("-") && !a.startsWith("<") && !a.startsWith(">") && !/^\d*[<>]/.test(a));
    return scriptArgs.length ? "verify" : "other";
  }
  if (base === "eval") {
    if (!args.length || depth > 6) return "other";
    return commandVerdict(args.join(" "), depth + 1).verdict;
  }
  if (base === "trap") {
    if (!args.length || depth > 6) return "other";
    return commandVerdict(args[0], depth + 1).verdict;
  }
  if (base === "npm" || base === "pnpm" || base === "yarn" || base === "bun") {
    const idx = positionalIndex(t, PACKAGE_FLAG_VALUES);
    if (idx < 0) return "other";
    const sub = t[idx];
    if (asksForInfo(t.slice(1))) return "other";
    if (sub === "pack" || sub === "dedupe") {
      return t.some((a) => a === "--dry-run") ? "verify" : "mutation";
    }
    if (sub === "audit") {
      const rest = targetAfter(t, idx + 1);
      return t.includes("--fix") || rest[0] === "fix" ? "mutation" : "verify";
    }
    if (sub === "run" || sub === "run-script") {
      const rest = targetAfter(t, idx + 1);
      if (!rest.length) return "other";
      return hasSnapshotUpdateFlag(args) ? "mutation" : "verify";
    }
    if ((sub === "test" || sub === "t") && hasSnapshotUpdateFlag(args)) return "mutation";
    if (PACKAGE_MUTATIONS.has(sub)) return "mutation";
    if (PACKAGE_INSPECTION.has(sub)) return "other";
    if (sub === "exec" || sub === "x" || sub === "dlx") {
      if (depth > 6) return "other";
      const rest = targetAfter(t, idx + 1);
      return rest.length ? segmentVerdict(rest, depth + 1) : "other";
    }
    if (PACKAGE_CHECKS.has(sub)) return "verify";
    // pnpm/yarn/bun allow a bare script name (pnpm lint, yarn build); npm needs run-script.
    if (hasSnapshotUpdateFlag(args)) return "mutation";
    return base === "npm" ? "other" : "verify";
  }
  if (base === "npx" || base === "pnpx" || base === "bunx") {
    if (depth > 6) return "other";
    const rest = npxTarget(t);
    return rest.length ? segmentVerdict(rest, depth + 1) : "other";
  }
  if (base === "pacman" || base === "yay") {
    if (args.some((a) => a === "--sync" || (a === "-S") || (/^-[A-Za-z]+$/.test(a) && a.includes("S") && !a.includes("s")))) return "mutation";
    return "other";
  }
  if (["pip", "pip3", "apt", "apt-get", "dnf", "brew"].includes(base)) {
    const sub = packageSubcommand(t);
    if (PACKAGE_MUTATIONS.has(sub)) return "mutation";
    return "other";
  }
  if (base === "tar" || base === "bsdtar") {
    const mutFlag = args.some((a) => {
      if (a.startsWith("--")) {
        return ["--create", "--extract", "--get", "--append", "--update", "--delete", "--concatenate"].includes(a);
      }
      return /^-[A-Za-z]*[xcruA]/.test(a);
    });
    const oldStyle = args.length > 0 && !args[0].startsWith("-") && /^[A-Za-z]+$/.test(args[0]) && /[xcruA]/.test(args[0]);
    return mutFlag || oldStyle ? "mutation" : "other";
  }
  if (base === "7z" || base === "7za" || base === "7zz") {
    const sub = firstPositional(args, new Set());
    return ["x", "e", "a", "u"].includes(sub) ? "mutation" : "other";
  }
  if (base === "find") {
    if (args.some((a) => ["-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprintf", "-fls"].includes(a))) return "mutation";
    return "other";
  }
  if (base === "fd") {
    if (args.some((a) => ["-x", "--exec", "-X", "--exec-batch"].includes(a))) return "mutation";
    return "other";
  }
  if (base === "curl") {
    const writesFile = (v: string | undefined) => v !== undefined && v !== "" && v !== "-" && v !== "/dev/null";
    let hasOutput = false;
    for (let i = 0; i < args.length && !hasOutput; i++) {
      const a = args[i];
      const next = args[i + 1];
      if (a === "-o" || a === "-O" || a === "--output" || a === "--remote-name" || a === "--output-dir" || a === "--trace" || a === "--trace-ascii" || a === "--trace-config" || a === "--upload-file" || a === "-T") hasOutput = true;
      else if (a.startsWith("--output=") || a.startsWith("--output-dir=") || a.startsWith("--trace=") || a.startsWith("--trace-ascii=") || a.startsWith("--trace-config=") || a.startsWith("--upload-file=")) hasOutput = true;
      else if (a === "--dump-header" || a === "-D") hasOutput = writesFile(next);
      else if (a.startsWith("--dump-header=")) hasOutput = writesFile(a.slice("--dump-header=".length));
      else if (a === "--cookie-jar" || a === "-c") hasOutput = writesFile(next);
      else if (a.startsWith("--cookie-jar=")) hasOutput = writesFile(a.slice("--cookie-jar=".length));
      else if (/^-[A-Za-z]+$/.test(a) && (a.includes("o") || a.includes("O"))) hasOutput = true;
      else if (/^-[A-Za-z]*o\S/.test(a) && !a.endsWith("/dev/null") && a.slice(a.indexOf("o") + 1) !== "-") hasOutput = true;
      else if (/^-[A-Za-z]*D\S/.test(a)) hasOutput = writesFile(a.slice(a.indexOf("D") + 1));
      else if (/^-[A-Za-z]*c$/.test(a) && a !== "-c") hasOutput = writesFile(next);
      else if (/^-[A-Za-z]*c\S/.test(a)) hasOutput = writesFile(a.slice(a.indexOf("c") + 1));
    }
    if (hasOutput) return "mutation";
    const mIdx = args.findIndex((a) => a === "-X" || a === "--request");
    const method = mIdx >= 0 ? args[mIdx + 1] : args.find((a) => a.startsWith("--request="))?.slice("--request=".length);
    if (method && method !== "GET" && method !== "HEAD") return "mutation";
    if (args.some((a) => a === "-d" || a === "--data" || a.startsWith("--data=") || a === "-F" || a === "--form" || a.startsWith("--form="))) return "mutation";
    const fails = args.some((a) => a === "--fail" || a === "--fail-with-body" || (/^-[A-Za-z]+$/.test(a) && a.includes("f")));
    return fails ? "verify" : "other";
  }
  if (base === "wget") {
    if (args.includes("--spider")) return "verify";
    let hasOutputFlag = false;
    let outputDash = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-O" || a === "--output-document") {
        hasOutputFlag = true;
        if (args[i + 1] === "-") outputDash = true;
      } else if (/^-[A-Za-z]*O/.test(a)) {
        hasOutputFlag = true;
        if (/O-/.test(a)) outputDash = true;
      }
    }
    if (hasOutputFlag && outputDash) return "other";
    return "mutation";
  }
  if (base === "sed") {
    return args.some((a) => /^-[A-Za-z]*i/.test(a) || a.startsWith("--in-place")) ? "mutation" : "other";
  }
  if (base === "awk" || base === "gawk" || base === "mawk" || base === "nawk") {
    const inplace = args.some((a, i) => a === "--inplace" || a.startsWith("--inplace=") || (a === "-i" && args[i + 1] === "inplace") || (/^-i/.test(a) && a.includes("inplace")));
    const program = args.join(" ");
    if (inplace || /\bsystem\s*\(/.test(program) || /\bprint[f]?\s*>/.test(program)) return "mutation";
    return "other";
  }
  if (base === "yq") {
    return args.some((a) => a === "-i" || a === "--in-place" || a.startsWith("--in-place=") || /^-[A-Za-z]*i/.test(a)) ? "mutation" : "other";
  }
  if (base === "gem") {
    const sub = firstPositional(args, new Set(["--user-install", "-i", "--install-dir", "--bindir"]));
    return sub === "install" || sub === "update" ? "mutation" : "other";
  }
  if (base === "bundle") {
    const sub = firstPositional(args, new Set());
    if (sub === "exec") {
      const rest = args.slice(args.indexOf("exec") + 1);
      return rest.length ? segmentVerdict(rest, depth + 1) : "other";
    }
    return ["install", "add", "update", "remove"].includes(sub) ? "mutation" : "other";
  }
  if (base === "composer") {
    const sub = firstPositional(args, new Set());
    return ["install", "require", "remove", "update", "create-project"].includes(sub) ? "mutation" : "other";
  }
  if (base === "helm") {
    const sub = firstPositional(args, new Set());
    return ["install", "upgrade", "uninstall", "delete"].includes(sub) ? "mutation" : "other";
  }
  if (base === "kubectl") {
    const sub = firstPositional(args, new Set());
    return ["apply", "create", "delete", "replace", "patch", "scale", "rollout", "exec", "port-forward", "cp"].includes(sub) ? "mutation" : "other";
  }
  if (base === "docker" || base === "docker-compose" || base === "podman") {
    const subs = args.filter((a) => !a.startsWith("-"));
    const mutating = ["up", "down", "build", "run", "rm", "restart", "stop", "start", "kill", "pull", "push", "exec", "create", "tag", "rmi", "load", "commit", "cp"];
    const act = base === "docker-compose" ? subs[0] : subs[1] === undefined && subs[0] === "compose" ? "" : subs[0] === "compose" ? subs[1] : subs[0];
    return mutating.includes(act || "") ? "mutation" : "other";
  }
  if (base === "test" || base === "[") return "verify";
  if (MUTATION_WORDS.has(base)) return "mutation";
  const known = knownVerifier(base, args, depth);
  if (known) return known;
  if (INSPECTION_WORDS.has(base)) return "other";
  if (word.startsWith("./") || word.startsWith("../") || word.startsWith("/")) {
    if (/(test|check|verify|build|lint|typecheck|spec|ci)/i.test(base)) return "verify";
  }
  return "other";
}


export function commandVerdict(command: string, depth = 0): { verdict: SegmentVerdict; sawVerify: boolean } {
  const text = String(command || "").trim();
  if (!text) return { verdict: "other", sawVerify: false };
  // || and pipelines take their exit status from a later command, so a passing
  // whole-command exit cannot prove the verify segment passed.
  if (/\|\|/.test(text) || /[^|]\|(?![|&])/.test(text) || text.startsWith("|")) {
    return { verdict: "other", sawVerify: false };
  }
  let sawVerify = false;
  if (/\$\(\s*shell[\s)]/.test(text)) return { verdict: "mutation", sawVerify };
  if (depth <= 6) {
    for (const inner of extractEmbeddedCommands(text)) {
      const embedded = commandVerdict(inner, depth + 1);
      if (embedded.verdict === "mutation") return { verdict: "mutation", sawVerify };
      if (embedded.verdict === "verify") sawVerify = true;
    }
  }
  const { segments, mutatingRedirect, heredocBodies } = splitShell(text);
  if (mutatingRedirect) return { verdict: "mutation", sawVerify };
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i].trim();
    if (!seg) continue;
    const tokens = tokenizeSegment(seg);
    const verdict = segmentVerdict(tokens, depth);
    if (verdict === "mutation") return { verdict: "mutation", sawVerify };
    if (verdict === "verify" && !seg.startsWith("!")) sawVerify = true;
    const stripped = stripPrefixes(tokens);
    const base = stripped.length ? baseName(stripped[0]) : "";
    if (SHELLS.has(base)) {
      for (const doc of heredocBodies) {
        if (doc.segmentIndex !== i) continue;
        if (depth > 6) continue;
        const inner = commandVerdict(doc.body, depth + 1);
        if (inner.verdict === "mutation") return { verdict: "mutation", sawVerify };
        if (inner.verdict === "verify") sawVerify = true;
      }
    }
  }
  return { verdict: sawVerify ? "verify" : "other", sawVerify };
}

/** True when a shell command verifies the workspace (test, build, lint, typecheck, script, assertion). */
export function isCheckCommand(command: string): boolean {
  return commandVerdict(command).verdict === "verify";
}

/** True when a shell command changes files or state (redirection, rm/mv/cp, package install, ...). */
export function isMutatingCommand(command: string): boolean {
  return commandVerdict(command).verdict === "mutation";
}
