import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { runKernelAsync } from "./kernel-spawn.ts";
import { decodeReceiptToken, formatReceipt, parseReceipt, type Parsed } from "./gate-receipt.ts";
import { validateEvidence } from "./evidence.ts";
import { sha256, writePrivateTempFile } from "./util.ts";
import { failedCheckSummary, shortCheckCommand } from "./check-summary.ts";
import { checkCommandMayWrite } from "./workspace-diff.ts";
import type { GateResult, GateVerdict, ReceiptCheck } from "./types.ts";

export { formatReceipt, parseReceipt } from "./gate-receipt.ts";

export type Verdict = { verdict: GateVerdict; summary: string; lastEditAt: number | null };

/** The TS mirror of the Rattle core. Must return the same verdict as core/rattle/src/main.rt. */
export function classifyTS(text: string): Verdict {
  const p = parseReceipt(text);
  return classifyParsed(p);
}

function classifyContract(p: Parsed): Verdict {
  const contract = p.contract!;
  const lastEditAt = p.edits.length ? Math.max(...p.edits.map((e) => e.at)) : null;
  const firstEditAt = p.edits.length ? Math.min(...p.edits.map((e) => e.at)) : null;
  const inconclusive = (summary: string): Verdict => ({ verdict: "INCONCLUSIVE", summary, lastEditAt });
  if (contract.invalid) return inconclusive("Done contract is invalid: " + decodeReceiptToken(contract.invalid).slice(0, 140));
  if (contract.criteria.length < 1 || contract.criteria.length > 3) {
    return inconclusive("Done contract must have one to three criteria.");
  }
  let failedCriterion: string | null = null;
  for (let i = 0; i < contract.criteria.length; i++) {
    const c = contract.criteria[i];
    const label = decodeReceiptToken(c.text) || decodeReceiptToken(c.target) || "criterion " + (i + 1);
    if (!contract.late) {
      const baseOk = c.kind === "artifact" ? c.baseline.state === "exists" || c.baseline.state === "absent" : c.baseline.state === "pass" || c.baseline.state === "fail";
      const baseExitOk = c.kind === "artifact" || c.baseline.exitCode !== null;
      if (!baseOk || !baseExitOk || c.baseline.at === null) {
        return inconclusive("Missing baseline before the first edit for: " + label.slice(0, 120));
      }
      if (p.edits.length > 0 && (firstEditAt === null || c.baseline.at >= firstEditAt)) {
        return inconclusive("Missing baseline before the first edit for: " + label.slice(0, 120));
      }
    }
    if (p.edits.length === 0) continue;
    if (c.result.state === "missing" || c.result.state === "error" || c.result.state === "pass" || c.result.state === "fail") {
      if (c.result.state === "missing") {
        return inconclusive("No post-edit evidence mapped to: " + label.slice(0, 120));
      }
      if (c.result.state === "error") {
        return inconclusive("Evidence command could not run for: " + label.slice(0, 120));
      }
    } else {
      return inconclusive("Unknown evidence state for: " + label.slice(0, 120));
    }
    if (c.result.at === null || lastEditAt === null || c.result.at <= lastEditAt) {
      return inconclusive("Evidence was not recorded after the final edit for: " + label.slice(0, 120));
    }
    if (c.kind !== "artifact" && c.result.exitCode === null) {
      return inconclusive("Evidence command could not run for: " + label.slice(0, 120));
    }
    if (c.result.state === "fail" && failedCriterion === null) failedCriterion = label;
  }
  if (p.edits.length === 0) return { verdict: "NOT VERIFIED", summary: "No file changes to verify against the done contract.", lastEditAt: null };
  if (failedCriterion !== null) {
    return { verdict: "NOT VERIFIED", summary: "Done contract not verified: " + failedCriterion.slice(0, 140), lastEditAt };
  }
  return {
    verdict: "VERIFIED",
    summary: "Done contract verified: " + contract.criteria.length + "/" + contract.criteria.length + " criteria passed after the final edit.",
    lastEditAt,
  };
}

function classifyLegacy(p: Parsed, lastEditAt: number | null): Verdict {
  if (p.edits.length === 0) {
    if (p.checks.length === 0) return { verdict: "NO_CHANGES", summary: "No file changes to verify.", lastEditAt: null };
    let latest: ReceiptCheck | null = null;
    for (const c of p.checks) {
      if (!latest || c.at >= latest.at) latest = c;
    }
    if (!latest) return { verdict: "NO_CHANGES", summary: "No file changes to verify.", lastEditAt: null };
    if (latest.passed) {
      // A command that can change files cannot verify a check-only turn; the changed files must
      // be recorded as edits and checked after the last edit.
      if (checkCommandMayWrite(latest.command)) {
        return { verdict: "NEEDS_CHECK", summary: "The check command can change files; run a check again.", lastEditAt: null };
      }
      const short = shortCheckCommand(latest.command);
      return { verdict: "CHECK_PASSED", summary: short ? "Check passed: `" + short + "`." : "Check passed.", lastEditAt: null };
    }
    return { verdict: "CHECK_FAILED", summary: failedCheckSummary(latest.command, undefined, true), lastEditAt: null };
  }
  const after = p.checks.filter((c) => lastEditAt !== null && c.at > lastEditAt);
  if (after.length === 0) {
    const shellEdits = p.edits.filter((e) => e.kind === "shell");
    const shellFailed = (e: Parsed["edits"][number]): boolean =>
      e.outcome === "failed" || (typeof e.exitCode === "number" && e.exitCode !== 0);
    const lastShell = shellEdits.length > 0 ? shellEdits[shellEdits.length - 1] : undefined;
    const failedShell = lastShell && shellFailed(lastShell) ? lastShell : undefined;
    if (failedShell) {
      const oneLineCommand = (failedShell.command || "").replace(/\s+/g, " ").trim();
      const short = oneLineCommand.length > 80 ? oneLineCommand.slice(0, 80) + "..." : oneLineCommand;
      const summary = short
        ? "The command `" + short + "` failed. The edit is still applied."
        : "A shell command failed. The edit is still applied.";
      return { verdict: "NOT VERIFIED", summary, lastEditAt };
    }
    const shellOk = (e: Parsed["edits"][number]): boolean => e.outcome === "ok" && e.exitCode === 0;
    const allShellOk = shellEdits.every((e) => !shellFailed(e) && shellOk(e));
    const oneWayEdits = p.edits.filter((e) => e.doorClass === "one-way");
    const everyOneWayNamed = oneWayEdits.length > 0 && oneWayEdits.every((e) => Boolean(e.approval));
    const anyCheckFailed = p.checks.some((c) => !c.passed);
    const oneWayDeleteOnly =
      !anyCheckFailed &&
      p.edits.every(
        (e) =>
          e.kind === "shell" &&
          shellOk(e) &&
          e.doorClass === "one-way" &&
          Boolean(e.approval) &&
          /^(?:Shell delete|Deletes outside)/.test(e.doorReason || ""),
      );
    if (oneWayDeleteOnly) {
      return { verdict: "DONE", summary: "Done and recorded, nothing to check.", lastEditAt };
    }
    if (!anyCheckFailed && allShellOk && everyOneWayNamed && !p.checkAvailable) {
      return { verdict: "DONE", summary: "Done and recorded, nothing to check.", lastEditAt };
    }
    const oneWaySuccess = p.edits.some(
      (e) => e.kind === "shell" && e.doorClass === "one-way" && Boolean(e.approval) && shellOk(e),
    );
    const oneWayNote = !anyCheckFailed && allShellOk && oneWaySuccess;
    const hadCheck = p.checks.length > 0;
    if (!hadCheck && !anyCheckFailed && !p.checkAvailable) {
      return { verdict: "UNPROVEN", summary: "No check found, so this edit is unproven.", lastEditAt };
    }
    return {
      verdict: "NEEDS_CHECK",
      summary: oneWayNote
        ? "One-way change approved; no check ran after the last edit."
        : hadCheck
          ? "Code changed after the last check — run a check again."
          : "No check ran after the last edit.",
      lastEditAt,
    };
  }
  // The last check after the latest edit decides. (If it failed, the edit is not verified.)
  let last = after[0];
  for (const c of after) {
    if (c.at >= last.at) last = c;
  }
  if (last.passed) {
    const detail = last.exitCode === null ? "" : " (exit 0)";
    return { verdict: "VERIFIED", summary: "Last check passed after the final edit: " + last.command.slice(0, 140) + detail, lastEditAt };
  }
  return {
    verdict: "FAILED",
    summary: failedCheckSummary(last.command, undefined, false),
    lastEditAt,
  };
}

export function classifyParsed(p: Parsed): Verdict {
  const lastEditAt = p.edits.length ? Math.max(...p.edits.map((e) => e.at)) : null;
  const evidenceError = validateEvidence(p.evidence, {
    editCount: p.edits.length,
    checkCount: p.checks.length,
    criteria: (p.contract?.criteria || []).map((c) => ({ baselineAt: c.baseline.at, resultAt: c.result.at })),
  });
  if (evidenceError) return { verdict: "INCONCLUSIVE", summary: evidenceError, lastEditAt };
  if (p.contract && !p.contract.invalid) return classifyContract(p);
  const legacy = classifyLegacy(p, lastEditAt);
  if (p.contract?.invalid && (legacy.verdict === "NEEDS_CHECK" || legacy.verdict === "DONE" || legacy.verdict === "UNPROVEN")) {
    return { ...legacy, verdict: "NEEDS_CHECK", summary: "Edit applied. The model's check plan was unusable." };
  }
  return legacy;
}

export type CoreInfo = { path: string; exists: boolean; hash?: string };

export function resolveCorePath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.FLEET_IDE_RATTLE_CORE) return env.FLEET_IDE_RATTLE_CORE;
  const here = import.meta.dirname;
  return path.resolve(here, "../../core/build/fleet-gate");
}

export function coreInfo(env: NodeJS.ProcessEnv = process.env): CoreInfo {
  const p = resolveCorePath(env);
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return { path: p, exists: false };
    return { path: p, exists: true, hash: sha256(fs.readFileSync(p)).slice(0, 16) };
  } catch {
    return { path: p, exists: false };
  }
}

type GateOutput = { verdict: GateVerdict; summary: string };

function parseGateOutput(stdout: string): GateOutput | null {
  const out = stdout.split("\n").map((l) => l.trim()).filter(Boolean);
  const verdict = out[0] as GateVerdict;
  if (!["VERIFIED", "NEEDS_CHECK", "FAILED", "CHECK_PASSED", "CHECK_FAILED", "NO_CHANGES", "NOT VERIFIED", "INCONCLUSIVE", "DONE", "UNPROVEN"].includes(verdict)) return null;
  return { verdict, summary: out.slice(1).join(" ") };
}

function gateResult(text: string, source: "rattle" | "ts", summary: string, info?: CoreInfo, parsed?: GateOutput): GateResult {
  return {
    verdict: parsed ? parsed.verdict : classifyTS(text).verdict,
    source,
    ...(source === "rattle" && info?.hash ? { coreHash: info.hash } : {}),
    summary,
    checks: [],
    edits: [],
    receiptText: text,
    at: Date.now(),
  };
}

/** Evaluate a receipt. Runtime paths await this async bridge so a hanging kernel cannot block the daemon loop. */
export async function evaluateReceiptAsync(text: string, opts: { dir?: string; env?: NodeJS.ProcessEnv } = {}): Promise<GateResult> {
  const env = opts.env || process.env;
  const info = coreInfo(env);
  const ts = classifyTS(text);
  if (info.exists) {
    const dir = opts.dir || path.join(path.dirname(info.path), "tmp");
    let file: string | null = null;
    try {
      file = writePrivateTempFile(dir, "receipt", text);
      const res = await runKernelAsync(info.path, [file], 8000);
      const parsed = res.status === 0 ? parseGateOutput(res.stdout || "") : null;
      if (parsed) return gateResult(text, "rattle", parsed.summary || ts.summary, info, parsed);
    } catch {
      // fall through to the mirror
    } finally {
      if (file) {
        try {
          await fs.promises.unlink(file);
        } catch {
          // ignore
        }
      }
    }
  }
  return { verdict: ts.verdict, source: "ts", summary: ts.summary, checks: [], edits: [], receiptText: text, at: Date.now() };
}

/** Synchronous helper for the parity/unit suites. Runtime paths use evaluateReceiptAsync. */
export function evaluateReceipt(text: string, opts: { dir?: string; env?: NodeJS.ProcessEnv } = {}): GateResult {
  const env = opts.env || process.env;
  const info = coreInfo(env);
  const ts = classifyTS(text);
  if (info.exists) {
    const dir = opts.dir || path.join(path.dirname(info.path), "tmp");
    let file: string | null = null;
    try {
      file = writePrivateTempFile(dir, "receipt", text);
      const res = spawnSync(info.path, [file], { encoding: "utf8", timeout: 8000 });
      const parsed = res.status === 0 ? parseGateOutput(res.stdout || "") : null;
      if (parsed) return gateResult(text, "rattle", parsed.summary || ts.summary, info, parsed);
    } catch {
      // fall through to the mirror
    } finally {
      if (file) {
        try {
          fs.unlinkSync(file);
        } catch {
          // ignore
        }
      }
    }
  }
  return { verdict: ts.verdict, source: "ts", summary: ts.summary, checks: [], edits: [], receiptText: text, at: Date.now() };
}
