#!/usr/bin/env node
// Dev-only design detector report for Stolos. Runs Impeccable's deterministic detect on web/src,
// prints the finding count and top findings, and compares with the recorded baseline in
// docs/DESIGN.md. This script never edits files and is not a required CI check.
// Usage: npm run design:check   (or: node web/scripts/design-check.mjs)
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..", "..");
// Recorded baseline at 2026-12-20 in docs/DESIGN.md (Impeccable 4.13.16, web/src).
const BASELINE = 2;
const MAX_PRINT = 8;

const run = spawnSync("npx", ["--yes", "impeccable", "detect", "web/src", "--json"], {
  cwd: root,
  encoding: "utf8",
  timeout: 180000,
  maxBuffer: 16 * 1024 * 1024,
});

const offlineHint =
  "design-check: could not run Impeccable (npx may need network or a warm npm cache).\n" +
  "Use the written checklist in docs/DESIGN.md: critique at 390x844 and 1440x900 in light/dark,\n" +
  "check hover/press/focus, contrast, render-check green, no new primitive/component library.";

if (run.error || (!run.stdout && run.status !== 0)) {
  console.error(offlineHint);
  if (run.error) console.error(String(run.error.message || run.error));
  if (run.stderr) console.error(run.stderr.trim());
  process.exit(1);
}

let findings;
try {
  findings = JSON.parse(run.stdout);
} catch {
  console.error("design-check: could not parse Impeccable JSON output.");
  if (run.stderr) console.error(run.stderr.trim());
  console.error(offlineHint);
  process.exit(1);
}
if (!Array.isArray(findings)) {
  console.error("design-check: unexpected Impeccable JSON shape (expected an array).");
  process.exit(1);
}

const rel = (file) => {
  const abs = path.isAbsolute(file) ? file : path.resolve(root, file);
  const r = path.relative(root, abs);
  return r.startsWith("..") ? abs : r.split(path.sep).join("/");
};
const severityRank = { error: 0, warning: 1, info: 2 };
const sorted = [...findings].sort((a, b) => {
  const s = (severityRank[a?.severity] ?? 9) - (severityRank[b?.severity] ?? 9);
  if (s) return s;
  return String(rel(a?.file || "")).localeCompare(String(rel(b?.file || ""))) || Number(a?.line || 0) - Number(b?.line || 0);
});

console.log(`design-check: ${findings.length} finding${findings.length === 1 ? "" : "s"} in web/src (recorded baseline ${BASELINE})`);
if (findings.length > BASELINE) console.log(`design-check: ${findings.length - BASELINE} above baseline (baseline should only go down).`);
else if (findings.length < BASELINE) console.log(`design-check: ${BASELINE - findings.length} below baseline; update DESIGN.md after review.`);
else console.log("design-check: at baseline.");
if (findings.length) {
  console.log("top findings:");
  for (const f of sorted.slice(0, MAX_PRINT)) {
    const where = `${rel(f?.file || "?")}:${f?.line ?? "?"}`;
    const sev = f?.severity ? `[${f.severity}]` : "";
    const name = [f?.antipattern, f?.name].filter(Boolean).join(" — ");
    const snippet = f?.snippet ? ` (${String(f.snippet).replace(/\s+/g, " ").trim().slice(0, 60)})` : "";
    console.log(`  - ${name || "finding"} ${sev} ${where}${snippet}`);
  }
  if (findings.length > MAX_PRINT) console.log(`  … ${findings.length - MAX_PRINT} more`);
}
process.exit(0);
