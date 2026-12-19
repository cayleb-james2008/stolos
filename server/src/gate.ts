import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { sha256 } from "./util.ts";
import type { GateResult, GateVerdict, Receipt, ReceiptCheck, ReceiptEdit } from "./types.ts";

export function formatReceipt(turnId: string, startedAt: number, endedAt: number, stopReason: string, edits: ReceiptEdit[], checks: ReceiptCheck[]): string {
  const lines: string[] = [];
  lines.push("fleet-gate-receipt v1");
  lines.push("turn " + turnId);
  lines.push("started_at " + startedAt);
  lines.push("ended_at " + endedAt);
  lines.push("stop " + stopReason.replace(/\s+/g, "_"));
  for (const e of edits) {
    lines.push("edit " + e.at + " " + (e.path ? e.path.replace(/\s+/g, "_") : "-") + " " + (e.kind || "-"));
  }
  for (const c of checks) {
    lines.push("check " + c.at + " " + (c.passed ? "pass" : "fail") + " " + (c.exitCode === null ? "-" : String(c.exitCode)) + " " + c.command.replace(/\s+/g, " ").trim().slice(0, 400));
  }
  return lines.join("\n") + "\n";
}

type Parsed = {
  edits: Array<{ at: number; path: string; kind: string }>;
  checks: Array<{ at: number; passed: boolean; exitCode: number | null; command: string }>;
  ended: boolean;
};

export function parseReceipt(text: string): Parsed {
  const out: Parsed = { edits: [], checks: [], ended: false };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line === "fleet-gate-receipt v1") continue;
    const parts = line.split(" ");
    if (parts[0] === "edit" && parts.length >= 4) {
      const at = Number(parts[1]);
      if (Number.isFinite(at)) out.edits.push({ at, path: parts[2] === "-" ? "" : parts[2], kind: parts[3] });
    } else if (parts[0] === "check" && parts.length >= 5) {
      const at = Number(parts[1]);
      const passed = parts[2] === "pass";
      const exitCode = parts[3] === "-" ? null : Number(parts[3]);
      const command = parts.slice(4).join(" ");
      if (Number.isFinite(at)) out.checks.push({ at, passed, exitCode: Number.isFinite(exitCode as number) ? exitCode : null, command });
    } else if (parts[0] === "ended_at") {
      out.ended = true;
    } else if (parts[0] === "stop") {
      out.ended = true;
    }
  }
  return out;
}

export type Verdict = { verdict: GateVerdict; summary: string; lastEditAt: number | null };

/** The TS mirror of the Rattle core. Must return the same verdict as core/rattle/src/main.rt. */
export function classifyTS(text: string): Verdict {
  const p = parseReceipt(text);
  return classifyParsed(p);
}

export function classifyParsed(p: Parsed): Verdict {
  if (p.edits.length === 0) {
    return { verdict: "NO_CHANGES", summary: "No file changes to verify.", lastEditAt: null };
  }
  const lastEditAt = Math.max(...p.edits.map((e) => e.at));
  const after = p.checks.filter((c) => c.at > lastEditAt);
  if (after.length === 0) {
    const hadCheck = p.checks.length > 0;
    return {
      verdict: "NEEDS_CHECK",
      summary: hadCheck ? "Code changed after the last check — run a check again." : "No check ran after the last edit.",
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
    summary: "Last check failed" + (last.exitCode !== null ? " (exit " + last.exitCode + ")" : "") + ": " + last.command.slice(0, 140),
    lastEditAt,
  };
}

export type CoreInfo = { path: string; exists: boolean; hash?: string };

export function resolveCorePath(env: NodeJS.ProcessEnv = process.env): string {
  if (env.FLEET_IDE_RATTLE_CORE) return env.FLEET_IDE_RATTLE_CORE;
  const here = path.dirname(new URL(import.meta.url).pathname);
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

/** Evaluate a receipt. Uses the Rattle-verified binary when present; the TS mirror otherwise (clearly labelled). */
export function evaluateReceipt(text: string, opts: { dir?: string; env?: NodeJS.ProcessEnv } = {}): GateResult {
  const env = opts.env || process.env;
  const info = coreInfo(env);
  const ts = classifyTS(text);
  if (info.exists) {
    const dir = opts.dir || path.join(path.dirname(info.path), "tmp");
    const file = path.join(dir, "receipt-" + Date.now() + "-" + Math.random().toString(16).slice(2, 8) + ".txt");
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, text);
      const res = spawnSync(info.path, [file], { encoding: "utf8", timeout: 8000 });
      const out = (res.stdout || "").split("\n").map((l) => l.trim()).filter(Boolean);
      const verdict = out[0] as GateVerdict;
      if (res.status === 0 && ["VERIFIED", "NEEDS_CHECK", "FAILED", "NO_CHANGES"].includes(verdict)) {
        return {
          verdict,
          source: "rattle",
          coreHash: info.hash,
          summary: out.slice(1).join(" ") || ts.summary,
          checks: [],
          edits: [],
          receiptText: text,
          at: Date.now(),
        };
      }
    } catch {
      // fall through to the mirror
    } finally {
      try {
        fs.unlinkSync(file);
      } catch {
        // ignore
      }
    }
  }
  return { verdict: ts.verdict, source: "ts", summary: ts.summary, checks: [], edits: [], receiptText: text, at: Date.now() };
}
