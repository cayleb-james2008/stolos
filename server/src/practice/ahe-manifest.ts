// Falsifiable AHE (Automated Harness Engineering) change manifests.
// Enforces deterministic-first artifact hierarchy (check / ast-grep > forge_tool > skill > rule),
// explicit target_traces + expected_flips, immutable eval_manifest_sha256, and diff_sha256 fingerprinting.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { redactSecrets } from "../project-memory.ts";
import { uid, writePrivateFileSync } from "../util.ts";

export type ArtifactKind = "check" | "forge_tool" | "skill" | "rule";

/** Deterministic-first hierarchy: always prefer runnable checks & forged tools over prose rules. */
export const ARTIFACT_PRIORITY: readonly ArtifactKind[] = ["check", "forge_tool", "skill", "rule"];

export type ExpectedFlip = {
  trace_id: string;
  before: "fail";
  after: "pass";
  check?: string;
};

export type AheManifest = {
  id: string;
  created_at: number;
  projectId: string | null;
  artifact_kind: ArtifactKind;
  title: string;
  proposal: string;
  /** Deterministic command or ast-grep rule when artifact_kind is check/forge_tool. */
  command?: string;
  target_traces: string[];
  expected_flips: ExpectedFlip[];
  eval_manifest_sha256: string;
  diff_sha256: string;
  revert_target?: { kind: ArtifactKind; path?: string; rule_id?: string };
};

export type ManifestValidation = {
  ok: boolean;
  reasons: string[];
};

export function sha256(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
}

/** Compute an immutable SHA-256 over the locked evaluation tasks / fixtures. */
export function computeEvalManifestSha(evalTasks: unknown): string {
  return sha256(canonicalJson(evalTasks));
}

/** Normalize a proposal + command into a stable diff hash for RRSI history anti-repeat. */
export function computeDiffSha(artifactKind: ArtifactKind, proposal: string, command?: string): string {
  const norm = [artifactKind, proposal.replace(/\s+/g, " ").trim().toLowerCase(), (command ?? "").replace(/\s+/g, " ").trim()].join("\n");
  return sha256(norm);
}

/** Form-agnostic content hash so reverting a rule also blocks re-adding the same text under another artifact kind. */
export function computeTextSha(proposal: string): string {
  return sha256(proposal.replace(/\s+/g, " ").trim().toLowerCase());
}

/**
 * Deterministic-first artifact selector:
 * 1. check (ast-grep / deterministic shell verifier)
 * 2. forge_tool (fleet forge reusable CLI verifier/helper)
 * 3. skill (multi-step workflow procedure)
 * 4. rule (last-resort concise prose rule)
 */
export function chooseArtifactKind(signals: {
  hasCheckCommand?: boolean;
  hasAstPattern?: boolean;
  reusableTool?: boolean;
  multiStepProcedure?: boolean;
}): ArtifactKind {
  if (signals.hasAstPattern || signals.hasCheckCommand) return "check";
  if (signals.reusableTool) return "forge_tool";
  if (signals.multiStepProcedure) return "skill";
  return "rule";
}

/** Rank two artifact kinds; negative means `a` is preferred over `b` (more deterministic). */
export function compareArtifactPreference(a: ArtifactKind, b: ArtifactKind): number {
  return ARTIFACT_PRIORITY.indexOf(a) - ARTIFACT_PRIORITY.indexOf(b);
}

export function buildManifest(input: {
  projectId: string | null;
  artifact_kind: ArtifactKind;
  title: string;
  proposal: string;
  command?: string;
  target_traces: string[];
  expected_flips: ExpectedFlip[];
  eval_manifest_sha256: string;
  revert_target?: AheManifest["revert_target"];
  now?: number;
}): AheManifest {
  const proposal = redactSecrets(input.proposal).trim();
  const title = redactSecrets(input.title).replace(/\s+/g, " ").trim().slice(0, 140);
  const command = input.command ? redactSecrets(input.command).trim() : undefined;
  return {
    id: uid("ahe"),
    created_at: input.now ?? Date.now(),
    projectId: input.projectId,
    artifact_kind: input.artifact_kind,
    title,
    proposal,
    ...(command ? { command } : {}),
    target_traces: [...new Set(input.target_traces.filter(Boolean))],
    expected_flips: input.expected_flips,
    eval_manifest_sha256: input.eval_manifest_sha256,
    diff_sha256: computeDiffSha(input.artifact_kind, proposal, command),
    ...(input.revert_target ? { revert_target: input.revert_target } : {}),
  };
}

/** Verify a manifest is falsifiable, well-formed, and preserves the immutable eval SHA-256. */
export function validateManifest(manifest: AheManifest, lockedEvalSha?: string): ManifestValidation {
  const reasons: string[] = [];
  if (!ARTIFACT_PRIORITY.includes(manifest.artifact_kind)) reasons.push("Unknown artifact_kind: " + String(manifest.artifact_kind));
  if (!manifest.proposal.trim()) reasons.push("Empty proposal text.");
  if (!manifest.target_traces.length) reasons.push("Manifest must name at least one target_trace.");
  if (!manifest.expected_flips.length) reasons.push("Manifest must declare at least one expected_flip (fail -> pass).");
  for (const flip of manifest.expected_flips) {
    if (flip.before !== "fail" || flip.after !== "pass") reasons.push(`Invalid flip for ${flip.trace_id}: must flip fail -> pass.`);
    if (!manifest.target_traces.includes(flip.trace_id)) reasons.push(`Expected flip trace ${flip.trace_id} missing from target_traces.`);
  }
  if (!/^[a-f0-9]{64}$/.test(manifest.eval_manifest_sha256)) reasons.push("Missing or malformed eval_manifest_sha256.");
  if (lockedEvalSha && manifest.eval_manifest_sha256 !== lockedEvalSha) {
    reasons.push("Immutable eval_manifest_sha256 mismatch (eval tampering rejected).");
  }
  if ((manifest.artifact_kind === "check" || manifest.artifact_kind === "forge_tool") && !manifest.command?.trim()) {
    reasons.push(`Artifact kind '${manifest.artifact_kind}' requires a deterministic command.`);
  }
  const recomputed = computeDiffSha(manifest.artifact_kind, manifest.proposal, manifest.command);
  if (manifest.diff_sha256 !== recomputed) reasons.push("diff_sha256 does not match manifest proposal.");
  return { ok: reasons.length === 0, reasons };
}

/** Persist an approved/evaluated manifest under `<dataDir>/manifests/<id>.json`. */
export function saveManifest(dataDir: string, manifest: AheManifest): string {
  const dir = path.join(dataDir, "manifests");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, manifest.id + ".json");
  writePrivateFileSync(file, JSON.stringify(manifest, null, 2));
  return file;
}

export function loadManifests(dataDir: string): AheManifest[] {
  const dir = path.join(dataDir, "manifests");
  if (!fs.existsSync(dir)) return [];
  const out: AheManifest[] = [];
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    try {
      out.push(JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")) as AheManifest);
    } catch {}
  }
  return out.sort((a, b) => b.created_at - a.created_at);
}
