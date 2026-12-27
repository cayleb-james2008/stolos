// "By job" helper model routing (owner 2026-12-24):
//   fast/cheap/free -> scout, runner, researcher
//   mid-tier        -> builder
//   flagship + cross-family cold review -> architect, verifier, reviewer

export type RoleKind = "scout" | "runner" | "researcher" | "builder" | "architect" | "verifier" | "reviewer";
export type ModelTier = "fast" | "mid" | "flagship";
export type ModelFamily = "anthropic" | "openai" | "google" | "other";

export type RouteDecision = {
  role: RoleKind;
  tier: ModelTier;
  model: string;
  family: ModelFamily;
  crossFamily: boolean;
  reason: string;
};

const ROLE_TIERS: Record<RoleKind, ModelTier> = {
  scout: "fast",
  runner: "fast",
  researcher: "fast",
  builder: "mid",
  architect: "flagship",
  verifier: "flagship",
  reviewer: "flagship",
};

const DEFAULT_BY_TIER: Record<ModelTier, string[]> = {
  fast: [
    "claude/claude-haiku-4-5",
    "opencode/deepseek-v4.1-flash-free",
    "google/gemini-3.5-flash-lite",
    "codex/gpt-5.6-luna",
  ],
  mid: [
    "claude/claude-sonnet-4-6",
    "google/gemini-4-carbon",
    "codex/gpt-6-luna",
    "opencode/deepseek-v4.1-flash-free",
  ],
  flagship: [
    "claude/claude-opus-4-6",
    "codex/gpt-6.1-terra",
    "google/gemini-4-neon",
    "opencode/google-ai-plan/gemini-4-neon",
  ],
};

/** Classify the vendor family of a model/connection key so cold verification uses a distinct model family. */
export function familyOf(modelKey?: string): ModelFamily {
  const s = (modelKey || "").toLowerCase();
  if (!s) return "other";
  if (/(claude|anthropic|haiku|sonnet|opus)/.test(s)) return "anthropic";
  if (/(codex|chatgpt|openai|gpt-|o1-|o3-|o4-)/.test(s)) return "openai";
  if (/(gemini|google|neon|hydrogen|carbon)/.test(s)) return "google";
  return "other";
}

/** Infer tier of a candidate model key from its identifier. */
export function tierOfModel(modelKey: string): ModelTier {
  const s = modelKey.toLowerCase();
  if (/(haiku|flash|lite|mini|small|nano|:free|-free)/.test(s)) return "fast";
  if (/(opus|terra|neon|hydrogen|pro|max|xhigh|o3|o1)/.test(s)) return "flagship";
  return "mid";
}

export function normalizeRole(role?: string): RoleKind {
  const r = (role || "").toLowerCase().trim();
  if (r === "scout" || r === "runner" || r === "researcher" || r === "builder" || r === "architect" || r === "verifier" || r === "reviewer") {
    return r;
  }
  if (/review|verify|audit|check/.test(r)) return "verifier";
  if (/arch|design|plan/.test(r)) return "architect";
  if (/research|read|search|explore|test|shot/.test(r)) return "scout";
  return "builder";
}

export function tierForRole(role: string): ModelTier {
  return ROLE_TIERS[normalizeRole(role)];
}

/** Choose the right helper model by job role, enforcing cross-family cold review for verifiers/reviewers. */
export function routeHelper(
  rawRole: string,
  opts: { authorModel?: string; available?: string[] } = {},
): RouteDecision {
  const role = normalizeRole(rawRole);
  const tier = ROLE_TIERS[role];
  const needsCross = role === "verifier" || role === "reviewer";
  const authorFamily = familyOf(opts.authorModel);

  const pool = opts.available?.length ? opts.available : DEFAULT_BY_TIER[tier];
  const tierMatches = pool.filter((m) => tierOfModel(m) === tier);
  const ordered = [...tierMatches, ...pool.filter((m) => !tierMatches.includes(m))];

  let picked = "";
  let crossFamily = false;

  if (needsCross && authorFamily !== "other") {
    const crossTier = tierMatches.find((m) => familyOf(m) !== authorFamily);
    const crossAny = ordered.find((m) => familyOf(m) !== authorFamily);
    const fallbackCross = DEFAULT_BY_TIER.flagship.find((m) => familyOf(m) !== authorFamily);
    picked = crossTier || crossAny || fallbackCross || ordered[0] || DEFAULT_BY_TIER[tier][0];
    crossFamily = familyOf(picked) !== authorFamily;
  } else {
    picked = ordered[0] || DEFAULT_BY_TIER[tier][0];
    crossFamily = authorFamily !== "other" && familyOf(picked) !== authorFamily;
  }

  const family = familyOf(picked);
  const reason = needsCross
    ? crossFamily
      ? `cold ${role} routed to cross-family flagship (${family} vs author ${authorFamily})`
      : `cold ${role} routed to flagship (${family}; no alternate family available)`
    : `${role} routed to ${tier}-tier model (${family})`;

  return { role, tier, model: picked, family, crossFamily, reason };
}

/** Short instruction fragment telling the lead agent which role/model lane to request. */
export function routingHint(rawRole: string, opts: { authorModel?: string; available?: string[] } = {}): string {
  const d = routeHelper(rawRole, opts);
  return `${d.role} -> ${d.model} (${d.reason})`;
}
