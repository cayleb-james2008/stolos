import fs from "node:fs";
import path from "node:path";
import { resolveWithin, sha256 } from "./util.ts";
import type { DoneContract, DoneContractCriterion, DoneContractResult } from "./types.ts";
import type { TurnRuntime } from "./engine-types.ts";

const MAX_BUFFER = 32 * 1024;

function invalidContract(request: string, recordedAt: number, why: string): DoneContract {
  return { request, criteria: [], recordedAt, invalid: why };
}

function artifactPathOk(raw: string): boolean {
  if (!raw || raw.includes("\0") || path.isAbsolute(raw)) return false;
  const parts = raw.split(/[\\/]+/);
  return !parts.includes("..");
}

function parseCriteria(raw: unknown): { criteria?: DoneContractCriterion[]; error?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "done_contract must be a JSON object" };
  const block = raw as Record<string, unknown>;
  const list = block.criteria;
  if (!Array.isArray(list) || list.length < 1 || list.length > 3) return { error: "done_contract needs one to three criteria" };
  const criteria: DoneContractCriterion[] = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) return { error: "criterion " + (i + 1) + " must be an object" };
    const rec = item as Record<string, unknown>;
    const hasCriterion = Object.prototype.hasOwnProperty.call(rec, "criterion");
    const givenText = typeof rec.criterion === "string" ? rec.criterion.trim() : "";
    // A bare check/artifact can omit the label; a blank label or an unknown label key (such as
    // "description") is still an unusable plan and keeps the existing invalid-contract note.
    const unknownKey = Object.keys(rec).some((k) => k !== "criterion" && k !== "check" && k !== "artifact");
    if (!givenText && (hasCriterion || unknownKey)) return { error: "criterion " + (i + 1) + " needs observable text" };
    const command = typeof rec.check === "string" ? rec.check.trim() : "";
    const artifact = typeof rec.artifact === "string" ? rec.artifact.trim() : "";
    if (Boolean(command) === Boolean(artifact)) return { error: "criterion " + (i + 1) + " needs exactly one check or artifact" };
    if (artifact && !artifactPathOk(artifact)) return { error: "criterion " + (i + 1) + " artifact path must stay inside the workspace" };
    // Models sometimes omit the label and give only the exact check or artifact. Derive a
    // plain label from that evidence instead of rejecting an otherwise usable plan.
    const text = givenText || (command ? "Check passes: " + command : "Artifact exists: " + artifact);
    criteria.push({
      criterion: text.slice(0, 400),
      evidence: command ? { kind: "check", command: command.slice(0, 400) } : { kind: "artifact", path: artifact.slice(0, 400) },
    });
  }
  return { criteria };
}

/** Inspect the JSON inside one <done_contract> block; returns an invalid contract on bad input. */
function parseContractBlock(block: string): { ok: true; parsed: unknown } | { ok: false } {
  const trimmed = block.trim();
  const untagged = trimmed.replace(/<\/[A-Za-z][A-Za-z0-9-]*>\s*$/, "").trim();
  const candidates = untagged && untagged !== trimmed ? [trimmed, untagged] : [trimmed];
  for (const candidate of candidates) {
    try {
      return { ok: true, parsed: JSON.parse(candidate) };
    } catch {
      // Some models close a complete criteria array with a stray closing tag instead of ]}.
      if (/^\{\s*"criteria"\s*:\s*\[/.test(candidate)) {
        try {
          return { ok: true, parsed: JSON.parse(candidate + "]}") };
        } catch {
          // fall through to the invalid plan
        }
      }
    }
  }
  return { ok: false };
}

/** Inspect the JSON inside one <done_contract> block; returns an invalid contract on bad input. */
export function parseDoneContractJson(block: string, request: string, recordedAt: number): DoneContract {
  const parsedBlock = parseContractBlock(block);
  if (!parsedBlock.ok) return invalidContract(request, recordedAt, "done_contract block is not valid JSON");
  const result = parseCriteria(parsedBlock.parsed);
  if (!result.criteria) return invalidContract(request, recordedAt, result.error || "done_contract is invalid");
  return { request, criteria: result.criteria, recordedAt };
}

export type ContractScan = { found: boolean; late: boolean; contract?: DoneContract };

/**
 * Accumulate agent text per message and accept one <done_contract> block only before
 * the first edit starts. The request wording always comes from the user's turn message.
 */
export function scanAgentContract(turn: TurnRuntime, messageId: string, text: string): ContractScan {
  if (turn.contractSeen) return { found: false, late: false };
  const key = messageId || "anon";
  const buffers = turn.contractBuffers || (turn.contractBuffers = new Map());
  const previous = buffers.get(key) || "";
  const next = (previous + text).slice(-MAX_BUFFER);
  buffers.set(key, next);
  const start = next.indexOf("<done_contract>");
  if (start < 0) return { found: false, late: false };
  const end = next.indexOf("</done_contract>", start + "<done_contract>".length);
  if (end < 0) return { found: false, late: false };
  turn.contractSeen = true;
  buffers.clear();
  const block = next.slice(start + "<done_contract>".length, end).trim();
  if (turn.editStarted || turn.baselineCaptured || turn.edits.length > 0) {
    const lateContract = parseDoneContractJson(block, turn.userRequest, Date.now());
    if (lateContract.invalid) {
      turn.done_contract = lateContract;
      return { found: true, late: true, contract: lateContract };
    }
    lateContract.late = true;
    const firstEditAt = turn.edits.length ? Math.min(...turn.edits.map((e) => e.at)) : null;
    if (firstEditAt !== null) {
      lateContract.criteria = lateContract.criteria.map((c) => {
        if (c.evidence.kind !== "check") return c;
        const wanted = c.evidence.command.trim();
        let found: (typeof turn.checks)[number] | null = null;
        for (const ch of turn.checks) {
          if (ch.at >= firstEditAt || ch.command.trim() !== wanted) continue;
          if (!found || ch.at >= found.at) found = ch;
        }
        if (!found) return c;
        const base = found.exitCode === null ? result("error", null, found.at) : result(found.passed ? "pass" : "fail", found.exitCode, found.at);
        return { ...c, baseline: found.eventSeq !== undefined ? { ...base, eventSeq: found.eventSeq } : base };
      });
    }
    turn.done_contract = lateContract;
    return { found: true, late: true, contract: lateContract };
  }
  const contract = parseDoneContractJson(block, turn.userRequest, Date.now());
  turn.done_contract = contract;
  return { found: true, late: false, contract };
}

function result(state: DoneContractResult["state"], exitCode: number | null, at: number | null, detail?: string): DoneContractResult {
  return { state, exitCode, at, ...(detail ? { detail } : {}) };
}

function snapshotArtifact(projectPath: string, relPath: string, at: number): DoneContractResult {
  const abs = resolveWithin(projectPath, relPath);
  if (!abs) return result("error", null, at, "artifact path is outside the workspace");
  try {
    const data = fs.readFileSync(abs);
    return result("exists", null, at, sha256(data));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return result("absent", null, at);
    return result("error", null, at, String((err as Error).message || err).slice(0, 200));
  }
}

function checkBaseline(turn: TurnRuntime, command: string, now: number): DoneContractResult {
  const wanted = command.trim();
  let found: (typeof turn.checks)[number] | null = null;
  for (const c of turn.checks) {
    if (c.at > now) continue;
    if (c.command.trim() !== wanted) continue;
    if (!found || c.at >= found.at) found = c;
  }
  if (!found) return result("missing", null, null);
  const out = found.exitCode === null ? result("error", null, found.at) : result(found.passed ? "pass" : "fail", found.exitCode, found.at);
  return found.eventSeq !== undefined ? { ...out, eventSeq: found.eventSeq } : out;
}

/** Mark that an edit attempt started; capture the contract baseline before any file changes. */
export function markEditStarted(projectPath: string, turn: TurnRuntime, now: number): DoneContract | undefined {
  turn.editStarted = true;
  if (!turn.done_contract || turn.baselineCaptured) return undefined;
  return captureContractBaseline(projectPath, turn, now);
}


/** Capture real baselines from checks/artifacts as they exist before the first edit. */
export function captureContractBaseline(projectPath: string, turn: TurnRuntime, now: number): DoneContract | undefined {
  if (!turn.done_contract || turn.baselineCaptured) return turn.done_contract;
  turn.baselineCaptured = true;
  const contract = turn.done_contract;
  contract.criteria = contract.criteria.map((c) => ({
    ...c,
    baseline:
      c.baseline ??
      (c.evidence.kind === "check"
        ? checkBaseline(turn, c.evidence.command, now)
        : snapshotArtifact(projectPath, c.evidence.path, now)),
  }));
  return contract;
}

/** Snapshot artifact criteria before a shell command can write, without locking the check baselines. */
export function captureArtifactBaselineBeforeCommand(projectPath: string, turn: TurnRuntime, now: number): void {
  if (!turn.done_contract || turn.baselineCaptured) return;
  for (const c of turn.done_contract.criteria) {
    if (c.evidence.kind !== "artifact" || c.baseline) continue;
    c.baseline = snapshotArtifact(projectPath, c.evidence.path, now);
  }
}

/** Capture post-last-edit evidence and decide whether each criterion's evidence meets its baseline. */
export function finalizeContract(projectPath: string, turn: TurnRuntime, endedAt: number): DoneContract | undefined {
  const contract = turn.done_contract;
  if (!contract) return undefined;
  const lastEditAt = turn.edits.length ? Math.max(...turn.edits.map((e) => e.at)) : null;
  contract.criteria = contract.criteria.map((c) => {
    if (c.evidence.kind === "check") {
      if (lastEditAt === null) return { ...c, result: result("missing", null, null) };
      const wanted = c.evidence.command.trim();
      let found: (typeof turn.checks)[number] | null = null;
      for (const ch of turn.checks) {
        if (ch.at <= lastEditAt) continue;
        if (ch.command.trim() !== wanted) continue;
        if (!found || ch.at >= found.at) found = ch;
      }
      if (!found) return { ...c, result: result("missing", null, null) };
      const out = found.exitCode === null ? result("error", null, found.at) : result(found.passed ? "pass" : "fail", found.exitCode, found.at);
      return { ...c, result: found.eventSeq !== undefined ? { ...out, eventSeq: found.eventSeq } : out };
    }
    const final = snapshotArtifact(projectPath, c.evidence.path, endedAt);
    if (final.state === "error") return { ...c, result: final };
    if (final.state === "absent") return { ...c, result: result("fail", null, endedAt) };
    const base = c.baseline;
    if (!base || base.state === "error" || base.state === "missing") return { ...c, result: result("error", null, endedAt) };
    const changed = base.state === "absent" || base.detail !== final.detail;
    return { ...c, result: result(changed ? "pass" : "fail", null, endedAt) };
  });
  return contract;
}
