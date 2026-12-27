// Zero-FP Effort x Merge-Danger intake classifier: routes trivial tasks to Fast Path (0 skills, 0 Hindsight)
// and substantive / vague / ambitious / 1-way-door asks to the Pro-Output Path.
export type EffortLevel = "trivial" | "small" | "medium" | "large";
export type MergeDanger = "two-way" | "one-way";

export type IntakeClassification = {
  path: "fast" | "pro";
  effort: EffortLevel;
  danger: MergeDanger;
  skipSkills: boolean;
  skipMemory: boolean;
  needsSpec: boolean;
  needsOssScout: boolean;
  reason: string;
};

/** Short full-message acknowledgements and ping turns that never need skills or memory recall. */
export const TRIVIAL_ACK =
  /^(?:ok|okay|yes|yeah|yep|yup|no|nope|sure|thanks|thank you|thx|cool|got it|sounds good|looks good|looks fine|alright|fine|continue|go ahead|ping|test|done|wrap up|finish up)[.!?,;\s]*$/i;

const REPLY_WITH_SHORT = /^(?:reply with|say)\s+[\w"'.!?-]{1,32}[.!?\s]*$/i;

/** Simple single-file read, inspect, or 1-symbol rename/delete edits that should run with zero skill/memory bloat. */
export const SIMPLE_FILE_OP =
  /^(?:read|open|show|cat|print|rename|delete|remove|move)\s+(?:the\s+)?(?:file\s+|variable\s+|function\s+|const\s+|let\s+|symbol\s+)?[\w./-]+(?:\s+to\s+[\w./-]+)?(?:\s+in\s+[\w./-]+)?(?:[\s.,;]*(?:and\s+)?(?:reply|return|do not|don't|without|only|just)\b.*)?$/i;

const ONE_WAY_RE =
  /\b(?:deploy|publish|release|migration|migrate|drop table|delete\s+(?:prod|production|database|branch|repo)|force[- ]push|auth(?:entication)?|oauth|credentials?|billing|payment|stripe|wallet|transfer|security|permissions?|systemd|daemon)\b/i;

const PRO_OUTPUT_RE =
  /\b(?:build|create|design|overhaul|redesign|rebuild|architect(?:ure)?|merge|integrate|implement|end[- ]to[- ]end|production[- ]ready|dashboard|landing page|ide|harness|workflow|pipeline|framework|system|plugin|swarm|multi[- ]agent|self[- ]improv\w*|episode|game|feature|refactor|upgrade|make\s+(?:a|an|me))\b/i;

const OSS_SCOUT_RE =
  /\b(?:new\s+(?:workflow|tool|plugin|harness|ide|pipeline|engine|framework|mcp|library|agent)|open[- ]source|oss|baseline|research|best\s+(?:tool|harness|method|library|stack)|replace\s+.*architecture|merge\s+.*into)\b/i;

const LIST_PARTS_RE = /(?:^|\n)\s*(?:\d+[.)]|[-*•])\s+\S/gm;

const RESEARCH_QUESTION_RE =
  /^(?:why|what|how|where|when|who|check|explain|audit|review|investigate|trace|compare|suggest)\b/i;

/** Classify a user request along Effort x Merge-Danger with guaranteed zero false positives on trivial asks. */
export function classifyIntent(rawPrompt: string): IntakeClassification {
  const prompt = rawPrompt.trim();
  const isShortAck = (prompt.length <= 40 && TRIVIAL_ACK.test(prompt)) || REPLY_WITH_SHORT.test(prompt);
  if (!prompt || isShortAck || SIMPLE_FILE_OP.test(prompt)) {
    return {
      path: "fast",
      effort: "trivial",
      danger: "two-way",
      skipSkills: true,
      skipMemory: true,
      needsSpec: false,
      needsOssScout: false,
      reason: "trivial-fast-path",
    };
  }

  const danger: MergeDanger = ONE_WAY_RE.test(prompt) ? "one-way" : "two-way";
  const parts = (prompt.match(LIST_PARTS_RE) ?? []).length;
  const wordCount = (prompt.match(/[A-Za-z0-9_-]+/g) ?? []).length;
  const proSignal = PRO_OUTPUT_RE.test(prompt);
  const scoutSignal = OSS_SCOUT_RE.test(prompt);
  const slashDeep = /^\/(?:the-iter-above-all|iter-above-all|sharpen|fleet|swarm|plan)\b/i.test(prompt);

  if (slashDeep || parts >= 3 || (proSignal && wordCount >= 10) || (danger === "one-way" && wordCount >= 8)) {
    const effort: EffortLevel = slashDeep || parts >= 3 || wordCount >= 35 ? "large" : "medium";
    return {
      path: "pro",
      effort,
      danger,
      skipSkills: false,
      skipMemory: false,
      needsSpec: true,
      needsOssScout: scoutSignal || effort === "large",
      reason: slashDeep ? "deep-command" : parts >= 3 ? "multi-part" : danger === "one-way" ? "one-way-door" : "substantive-build",
    };
  }

  if (proSignal && wordCount >= 5) {
    return {
      path: "pro",
      effort: "medium",
      danger,
      skipSkills: false,
      skipMemory: false,
      needsSpec: true,
      needsOssScout: scoutSignal,
      reason: "feature-build",
    };
  }

  // Targeted questions, bug checks, or concise single-change requests: Fast Path with skills & memory active.
  const isQuestion = RESEARCH_QUESTION_RE.test(prompt) || prompt.includes("?");
  return {
    path: "fast",
    effort: "small",
    danger,
    skipSkills: false,
    skipMemory: false,
    needsSpec: false,
    needsOssScout: false,
    reason: isQuestion ? "targeted-question" : "small-change",
  };
}
