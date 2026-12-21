// Shared check-run metrics for the hard and real use suites: split combined check
// commands into named parts when the exit code can prove each part, label baseline checks
// before the first product edit, and count repairs as reruns after a failed check.
import { isTestOrCheckConfigPath } from "../server/src/autonomy.ts";

export { isTestOrCheckConfigPath };

const norm = (s) => String(s).replace(/\s+/g, " ").trim().toLowerCase();

function matchesPattern(command, pattern) {
  const cmd = norm(command);
  const p = norm(pattern);
  return cmd === p || cmd.startsWith(p + " ");
}

/** The first successful edit to product code or docs; test-only edits do not end the baseline. */
export function firstRealEditAt(edits) {
  const successful = (Array.isArray(edits) ? edits : []).filter(
    (e) => e && e.outcome !== "failed" && Number.isFinite(e.at),
  );
  const real = successful.filter((e) => !e.path || !isTestOrCheckConfigPath(e.path));
  const pool = real.length ? real : successful;
  return pool.length ? Math.min(...pool.map((e) => e.at)) : null;
}

function splitPlainChain(raw) {
  const parts = [];
  let cur = "";
  let quote = null;
  let unsafe = false;
  let endedQuote = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && quote === '"' && i + 1 < raw.length) {
        cur += raw[++i];
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "\\") {
      if (i + 1 < raw.length) cur += ch + raw[++i];
      else unsafe = true;
      continue;
    }
    if (ch === "`" || (ch === "$" && raw[i + 1] === "(")) {
      unsafe = true;
      cur += ch;
      continue;
    }
    if (ch === "&" && raw[i + 1] === "&") {
      parts.push(cur.trim());
      cur = "";
      i++;
      continue;
    }
    if (ch === "|" && raw[i + 1] === "|") {
      parts.push(cur.trim());
      cur = "";
      i++;
      unsafe = true;
      continue;
    }
    if (ch === ";" || ch === "|" || ch === "\n" || ch === "\r" || (ch === "&" && raw[i - 1] !== ">" && raw[i + 1] !== ">")) {
      parts.push(cur.trim());
      cur = "";
      unsafe = true;
      continue;
    }
    if (ch === "(" || ch === ")" || ch === "<" || ch === ">") unsafe = true;
    cur += ch;
  }
  if (quote) endedQuote = true;
  parts.push(cur.trim());
  const nonEmpty = parts.filter(Boolean);
  if (endedQuote || nonEmpty.length <= 1) {
    const part = nonEmpty[0] || raw;
    return { chained: false, safe: !endedQuote, parts: [part] };
  }
  return { chained: true, safe: !unsafe, parts: nonEmpty };
}

function splitHeredocChain(raw) {
  if (!raw.includes("<<")) return null;
  const lines = raw.split(/\r?\n/);
  const match = /<<-?\s*(?:'([^']+)'|"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))/.exec(lines[0]);
  if (!match) return null;
  const delim = match[1] || match[2] || match[3];
  const stripTabs = /<<-/.test(match[0]);
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    const line = stripTabs ? lines[i].replace(/^\t+/, "") : lines[i];
    if (line === delim) {
      end = i;
      break;
    }
  }
  const label = lines[0].trim().replace(/\s+/g, " ") + " (script)";
  if (end < 0) return { chained: false, safe: true, parts: [label] };
  const rest = lines.slice(end + 1).join("\n").trim();
  if (!rest) return { chained: false, safe: true, parts: [label] };
  const tail = splitPlainChain(rest);
  return { chained: true, safe: tail.safe, parts: [label, ...tail.parts] };
}

/**
 * Split a check command into its parts. Only a plain top-level `&&` chain can be split
 * honestly on exit code 0. Other chains are reported as unsplit so no part is credited.
 */
export function splitCheckCommand(command) {
  const raw = String(command ?? "").trim();
  if (!raw) return { chained: false, safe: true, parts: [raw] };
  const heredoc = splitHeredocChain(raw);
  if (heredoc) return heredoc;
  return splitPlainChain(raw);
}

function findFailedPart(parts, outputTail) {
  const text = norm(outputTail || "");
  if (!text) return null;
  const ignored = new Set(["npm", "run", "pnpm", "yarn", "bun", "npx", "node", "nodejs", "sh", "bash", "dash", "env", "script", "python", "python3"]);
  const matches = [];
  for (const part of parts) {
    const tokens = norm(part)
      .split(/[^a-z0-9_./:-]+/)
      .filter((t) => t.length >= 3 && !ignored.has(t));
    if (tokens.length && tokens.some((token) => text.includes(token))) matches.push(part);
  }
  return matches.length === 1 ? matches[0] : null;
}

function runKey(check) {
  return [check.turnId || "", check.at ?? "", norm(check.command || check.name)].join("|");
}

function expandRawCheck(raw, firstEditAt) {
  const command = String(raw.command || "");
  const at = raw.at ?? null;
  const turnId = raw.turnId || "";
  const exitCode = raw.exitCode ?? null;
  const baseline = typeof at === "number" && firstEditAt !== null && at < firstEditAt;
  const split = splitCheckCommand(command);
  if (!split.chained) {
    const name = command || String(raw.name || "check");
    return [{ name, command: name, passed: Boolean(raw.passed), exitCode, at, turnId, baseline }];
  }
  if (split.safe && raw.passed === true && exitCode === 0) {
    return split.parts.map((part) => ({
      name: part,
      command: part,
      passed: true,
      exitCode: 0,
      at,
      turnId,
      baseline,
      chained: true,
    }));
  }
  const failedPart = raw.passed ? null : findFailedPart(split.parts, raw.outputTail);
  const name = "chain failed: " + split.parts.join(", ") + (failedPart ? " (" + failedPart + " failed)" : "");
  return [
    {
      name,
      command,
      passed: false,
      exitCode,
      at,
      turnId,
      baseline,
      chainFailed: true,
      parts: split.parts,
      ...(failedPart ? { failedPart } : {}),
    },
  ];
}

function matchesCheck(check, pattern) {
  if (matchesPattern(check.name, pattern)) return true;
  if (Array.isArray(check.parts)) return check.parts.some((part) => matchesPattern(part, pattern));
  return false;
}

export function summarizeChecks(rawChecks, rawEdits, patterns) {
  const firstEditAt = firstRealEditAt(rawEdits);
  const checkRuns = [];
  for (const raw of Array.isArray(rawChecks) ? rawChecks : []) {
    if (!raw) continue;
    checkRuns.push(...expandRawCheck(raw, firstEditAt));
  }
  const wanted = (Array.isArray(patterns) ? patterns : []).filter(Boolean);
  const runsByPattern = wanted.map((pattern) => checkRuns.filter((run) => matchesCheck(run, pattern)));
  const matched = new Map();
  for (const runs of runsByPattern) {
    for (const run of runs) matched.set(runKey(run), run);
  }
  const baselineChecks = [...matched.values()].filter((r) => r.baseline).length;
  const failedChecks = [...matched.values()].filter((r) => !r.baseline && !r.passed).length;
  const repairKeys = new Set();
  for (const runs of runsByPattern) {
    let failedSeen = false;
    for (const run of runs) {
      if (run.baseline) continue;
      if (failedSeen) repairKeys.add([run.turnId || "", run.at ?? ""].join("|"));
      if (!run.passed) failedSeen = true;
    }
  }
  const repairs = repairKeys.size;
  const allRequiredChecksRan = wanted.length > 0 && wanted.every((_, i) => runsByPattern[i].length > 0);
  const everyPatternFirstPassed =
    wanted.length > 0 &&
    allRequiredChecksRan &&
    runsByPattern.every((runs) => {
      const afterBaseline = runs.filter((r) => !r.baseline);
      return afterBaseline.length > 0 && afterBaseline[0].passed === true;
    });
  const everyPatternFinalPassed =
    wanted.length > 0 &&
    allRequiredChecksRan &&
    runsByPattern.every((runs) => {
      const afterBaseline = runs.filter((r) => !r.baseline);
      return afterBaseline.length > 0 && afterBaseline[afterBaseline.length - 1].passed === true;
    });
  const finalCheckPassed = wanted.length === 0 ? failedChecks === 0 : everyPatternFinalPassed;
  const firstTryPass =
    wanted.length === 0
      ? failedChecks === 0 && repairs === 0
      : allRequiredChecksRan && everyPatternFirstPassed && everyPatternFinalPassed && repairs === 0 && failedChecks === 0;
  const reproducedBeforeFix =
    wanted.length > 0 &&
    allRequiredChecksRan &&
    runsByPattern.every((runs) => runs.length > 0 && runs[0].passed === false && runs[runs.length - 1].passed === true);
  return {
    checkRuns,
    requiredCheckRuns: runsByPattern,
    baselineChecks,
    failedChecks,
    repairs,
    allRequiredChecksRan,
    finalCheckPassed,
    firstTryPass,
    reproducedBeforeFix,
  };
}
