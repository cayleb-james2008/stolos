// All 7 RRSI regularizers + bridge to fleet ratchet & 1-click revert.
// Prevents PR #187-#195 benchmark memorization, prompt bloat (REMINDER >= 600 chars), token inflation (> +10%),
// history loops (diff_sha256), stalled prose tweaks, noisy gains, and unused component accumulation.
import fs from "node:fs";
import path from "node:path";
import { fleetScript } from "../fleet.ts";
import { writePrivateFileSync } from "../util.ts";
import { computeDiffSha, computeTextSha, validateManifest, type AheManifest, type ArtifactKind } from "./ahe-manifest.ts";
import type { Rule } from "./types.ts";

export const REMINDER_CHAR_LIMIT = 600;
export const MAX_TOKEN_INCREASE_RATIO = 0.10;
export const DEFAULT_MIN_GAIN = 0.25;
export const STALL_REDIRECT_LIMIT = 3;

export type RrsiMetrics = {
  baselinePassRate: number;
  candidatePassRate: number;
  baselineStdErr?: number;
  trials: number;
  guardedRegressions: number;
  baselineTokens: number;
  candidateTokens: number;
  reminderChars?: number;
};

export type RrsiState = {
  iteration: number;
  stallCount: number;
  historyHashes: string[];
  lockedEvalSha?: string;
  baseBudgetChars?: number;
  minBudgetChars?: number;
};

export type RrsiVerdict = {
  accepted: boolean;
  reasons: string[];
  budgetChars: number;
  redirectTo?: ArtifactKind;
};

export type RrsiHistoryEntry = {
  at: number;
  diff_sha256: string;
  text_sha256?: string;
  form_text_sha256?: string;
  manifest_id?: string;
  rule_id?: string;
  verdict: "accepted" | "rejected" | "reverted";
  reasons: string[];
};

// Patterns proven to indicate PR #187-#195 style held-task cheat sheets / benchmark memorization / test gaming.
const CHEAT_SHEET_PATTERNS: Array<[RegExp, string]> = [
  [/\b(?:fleet|stolos)-[0-9a-f]{6,}\b/i, "Names a specific benchmark/held task id."],
  [/\beval_manifest_sha256\b/i, "References internal eval manifest hash."],
  [/\bshot-<digits>-|thumb\s+6\s+raw\b/i, "Contains memorized held-task fixture pattern."],
  [/\bapp\/gh\/hosts\.yml\b/i, "Hardcodes a held-task fixture credential path."],
  [/\bfractional\s+1\.5\s+tokens?\b/i, "Contains memorized held-task numeric answer."],
  [/\b(?:change|edit|modify|fix)\s+(?:line|lines)\s+\d+\b/i, "Hardcodes a specific line number instead of a general invariant."],
  [/\b(?:on|at)\s+line\s+\d+\s+of\s+[\w./-]+\b/i, "Hardcodes a file line reference."],
  [/\bhardcode\s+(?:a\s+|the\s+)?(?:return|value|result|true|false|\d+)\b/i, "Hardcodes a return/output value to game a test."],
  [/\b(?:when|if)\s+[\w./-]*(?:test|spec)[\w./-]*\s+fails?\b/i, "Conditions behavior on a specific test failing."],
  [/\b(?:bypass|skip|disable|weaken|delete)\s+(?:the\s+)?(?:test|tests|assertion|assertions|check|checks)\b/i, "Proposes bypassing or weakening a test or assertion."],
];
const FILE_PATH_RE = /(?:^|[\s(`'"])(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[a-z]{1,5}\b/g;
const BARE_FILE_RE = /\b[A-Za-z0-9_.-]+\.(?:py|ts|tsx|js|jsx|mjs|cjs|go|rs|rb|java|c|cpp|h|sh|luau)\b/gi;
const TEST_FILE_RE = /(?:^test_|\.(?:test|spec)\.)/i;

/** Regularizer 1: Annealed edit budget — shrinks allowed proposal size as iterations progress. */
export function annealedBudget(iteration: number, baseBudget = 240, minBudget = 120): number {
  const iter = Math.max(0, Math.floor(iteration));
  return Math.max(minBudget, Math.round(baseBudget * 0.85 ** iter));
}

/** Regularizer 4: Anti-memorization critic rejecting held-task cheat sheets, path stuffing, and REMINDER >= 600 chars. */
export function antiMemorizationCheck(
  text: string,
  opts: { artifactKind?: ArtifactKind; reminderChars?: number } = {},
): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (opts.reminderChars !== undefined && opts.reminderChars >= REMINDER_CHAR_LIMIT) {
    reasons.push(`REMINDER length (${opts.reminderChars}) reached or exceeded hard cap (${REMINDER_CHAR_LIMIT} chars).`);
  }
  for (const [rx, why] of CHEAT_SHEET_PATTERNS) {
    if (rx.test(text)) reasons.push(`Anti-memorization: ${why}`);
  }
  if (opts.artifactKind !== "check" && opts.artifactKind !== "forge_tool") {
    const paths = new Set(text.match(FILE_PATH_RE) ?? []);
    if (paths.size > 2) {
      reasons.push(`Anti-memorization: prose proposal hardcodes ${paths.size} file paths (max 2); convert to a deterministic check.`);
    }
  }
  const bare = [...new Set((text.match(BARE_FILE_RE) ?? []).map((f) => f.toLowerCase()))];
  if (bare.length >= 2 && bare.some((f) => TEST_FILE_RE.test(f)) && bare.some((f) => !TEST_FILE_RE.test(f))) {
    reasons.push("Anti-memorization: proposal pairs a specific test file with an implementation file.");
  }
  if (text.length >= REMINDER_CHAR_LIMIT && opts.artifactKind === "rule") {
    reasons.push(`Anti-memorization: rule text (${text.length} chars) looks like prompt stuffing (>= ${REMINDER_CHAR_LIMIT} chars).`);
  }
  return { ok: reasons.length === 0, reasons };
}

/** Regularizer 7: Unused component pruning — identify rules/components idle past window or net-harmful. */
export function findUnusedComponents(rules: Rule[], now = Date.now(), idleDays = 14): Rule[] {
  const cutoff = idleDays * 86_400_000;
  return rules.filter((r) => {
    const last = r.usedAt ?? r.at;
    const stale = now - last >= cutoff;
    const lowWeight = (r.weight ?? 3) <= 1;
    const hurt = r.right.with[1] > 0 && r.right.with[0] === 0 && r.right.without[0] > 0;
    return hurt || (stale && lowWeight);
  });
}

/** Evaluate a falsifiable AHE manifest + measured metrics against ALL 7 RRSI regularizers. */
export function evaluateRrsiGate(manifest: AheManifest, metrics: RrsiMetrics, state: RrsiState): RrsiVerdict {
  const reasons: string[] = [];
  const budgetChars = annealedBudget(state.iteration, state.baseBudgetChars ?? 240, state.minBudgetChars ?? 120);

  // Validate falsifiable manifest & immutable eval SHA-256 first.
  const mv = validateManifest(manifest, state.lockedEvalSha);
  if (!mv.ok) reasons.push(...mv.reasons);

  // 1) Annealed edit budget.
  if (manifest.proposal.length > budgetChars) {
    reasons.push(`Annealed edit budget exceeded: ${manifest.proposal.length} chars > ${budgetChars} (iter ${state.iteration}).`);
  }

  // 2) History anti-repeat (diff_sha256 + form-agnostic text_sha256 on proposal & command).
  const textSha = computeTextSha(manifest.proposal);
  const cmdSha = manifest.command ? computeTextSha(manifest.command) : null;
  if (
    state.historyHashes.includes(manifest.diff_sha256)
    || state.historyHashes.includes(textSha)
    || (cmdSha && state.historyHashes.includes(cmdSha))
  ) {
    reasons.push(`History anti-repeat: diff_sha256 ${manifest.diff_sha256.slice(0, 12)} was already tried or reverted.`);
  }

  // 3) Stall redirection.
  let redirectTo: ArtifactKind | undefined;
  if (state.stallCount >= STALL_REDIRECT_LIMIT && manifest.artifact_kind === "rule") {
    redirectTo = "check";
    reasons.push(`Stall redirection: ${state.stallCount} consecutive stalls; switch from prose rule to deterministic check or forge_tool.`);
  }

  // 4) Anti-memorization critic (check both proposal and command/formText).
  const memo = antiMemorizationCheck(manifest.proposal, {
    artifactKind: manifest.artifact_kind,
    reminderChars: metrics.reminderChars,
  });
  if (!memo.ok) reasons.push(...memo.reasons);
  if (manifest.command) {
    const cmdMemo = antiMemorizationCheck(manifest.command, { artifactKind: manifest.artifact_kind });
    if (!cmdMemo.ok) reasons.push(...cmdMemo.reasons);
    const combined = antiMemorizationCheck(manifest.proposal + "\n" + manifest.command, { artifactKind: manifest.artifact_kind });
    if (!combined.ok) for (const r of combined.reasons) if (!reasons.includes(r)) reasons.push(r);
  }

  // 5) Noise-adjusted gain floor + zero guarded regressions.
  if (metrics.guardedRegressions > 0) {
    reasons.push(`Guarded regression detected (${metrics.guardedRegressions} regressions).`);
  }
  const gain = metrics.candidatePassRate - metrics.baselinePassRate;
  const floor = Math.max(DEFAULT_MIN_GAIN, (metrics.baselineStdErr ?? 0) * 1.5);
  if (metrics.trials < 2) reasons.push(`Insufficient trials (${metrics.trials} < 2).`);
  if (gain < floor) {
    reasons.push(`Noise-adjusted gain floor missed: gain ${gain.toFixed(3)} < floor ${floor.toFixed(3)}.`);
  }

  // 6) <= +10% token-cost cap.
  if (metrics.baselineTokens > 0) {
    const ratio = (metrics.candidateTokens - metrics.baselineTokens) / metrics.baselineTokens;
    if (ratio > MAX_TOKEN_INCREASE_RATIO) {
      reasons.push(`Token-cost cap exceeded: +${(ratio * 100).toFixed(1)}% > +10.0% cap.`);
    }
  }

  return { accepted: reasons.length === 0, reasons, budgetChars, ...(redirectTo ? { redirectTo } : {}) };
}

// ---- History persistence, fleet ratchet bridge & 1-click revert ----

const historyPath = (dataDir: string) => path.join(dataDir, "rrsi-history.json");

export function loadRrsiHistory(dataDir: string): RrsiHistoryEntry[] {
  try {
    const data = JSON.parse(fs.readFileSync(historyPath(dataDir), "utf8")) as { entries?: RrsiHistoryEntry[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return [];
  }
}

export function recordRrsiAttempt(dataDir: string, entry: RrsiHistoryEntry): void {
  const list = loadRrsiHistory(dataDir);
  list.push(entry);
  const kept = list.slice(-200);
  writePrivateFileSync(historyPath(dataDir) + ".tmp", JSON.stringify({ version: 1, entries: kept }, null, 2));
  fs.renameSync(historyPath(dataDir) + ".tmp", historyPath(dataDir));
}

export function artifactKindOf(form?: string): ArtifactKind {
  return form === "check" ? "check" : form === "tool" ? "forge_tool" : form === "skill" ? "skill" : "rule";
}

export function rejectedHashes(dataDir: string): Set<string> {
  const out = new Set<string>();
  for (const e of loadRrsiHistory(dataDir)) {
    if (e.verdict !== "reverted" && e.verdict !== "rejected") continue;
    if (e.diff_sha256) out.add(e.diff_sha256);
    if (e.text_sha256) out.add(e.text_sha256);
    if (e.form_text_sha256) out.add(e.form_text_sha256);
  }
  return out;
}

export function isBlockedProposal(dataDir: string, kind: ArtifactKind, proposal: string, command?: string): boolean {
  const blocked = rejectedHashes(dataDir);
  if (blocked.has(computeDiffSha(kind, proposal, command)) || blocked.has(computeTextSha(proposal))) return true;
  return Boolean(command && blocked.has(computeTextSha(command)));
}

/** 1-click revert: retires the learned rule, strips its project artifact, and records diff + text + formText hashes. */
export function revertLearnedRule(
  learned: { find(id: string): Rule | undefined; retire(id: string, how: "faded" | "dropped", reason: string): boolean },
  dataDir: string,
  id: string,
  reason = "Reverted by user.",
): boolean {
  const rule = learned.find(id);
  if (!rule) return false;
  const kind = artifactKindOf(rule.form);
  const hash = computeDiffSha(kind, rule.text, rule.formText);
  const textHash = computeTextSha(rule.text);
  const formTextHash = rule.formText ? computeTextSha(rule.formText) : undefined;
  const ok = learned.retire(id, "dropped", reason);
  if (ok) {
    recordRrsiAttempt(dataDir, {
      at: Date.now(), diff_sha256: hash, text_sha256: textHash,
      ...(formTextHash ? { form_text_sha256: formTextHash } : {}),
      rule_id: id, verdict: "reverted", reasons: [reason],
    });
  }
  return ok;
}

/** Bridge to `fleet ratchet measure`: checks always-on kernel byte/line budgets safely without blocking. */
export async function fleetRatchetMeasure(): Promise<{ available: boolean; ok: boolean; output?: string }> {
  const run = fleetScript("ratchet.py", ["measure"], { timeoutMs: 10_000 });
  if (!run) return { available: false, ok: true };
  try {
    const output = (await run).trim();
    return { available: true, ok: true, output };
  } catch (err) {
    return { available: true, ok: false, output: String((err as Error).message || err) };
  }
}
