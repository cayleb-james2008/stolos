// Strictly confined local directory vetting for OSS/MCP baselines (zero host repomix, zero secret leaks).
import fs from "node:fs";
import path from "node:path";
import { isMedia, isSecretFile, isSecretFolder, isSecretPath } from "../secret-files.ts";
import { isSecretWorkspacePath, isSecretWorkspaceRoot, resolveWithin } from "../util.ts";
import type { ScoutDeps, VetResult } from "./oss-scout.ts";

const SKIP_PREVIEW_DIRS = new Set(["node_modules", ".git", "dist", "build", "target", ".venv", "venv", ".next", "__pycache__"]);
const PERMISSIVE_SPDX = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "Unlicense", "CC0-1.0"]);
const COPYLEFT_OR_BLOCKED = new Set(["AGPL-3.0", "AGPL-3.0-only", "AGPL-3.0-or-later", "GPL-3.0", "NOASSERTION", "NONE", ""]);
const INJECTION_RE = /(?:ignore previous instructions|exfiltrate|curl\s+.*\|\s*(?:sh|bash)|rm\s+-rf\s+\/|process\.env\b.*fetch|cat\s+~\/\.ssh)/i;

export const isPermissiveSpdx = (spdx: string | null | undefined): boolean =>
  Boolean(spdx && PERMISSIVE_SPDX.has(spdx.trim()) && !COPYLEFT_OR_BLOCKED.has(spdx.trim()));

function hasBlockedSegment(p: string): boolean {
  const segs = p.split(path.sep).filter(Boolean);
  return segs.some((seg) => {
    const low = seg.toLowerCase();
    return low === ".ssh" || low === ".gnupg" || low === ".aws" || low === ".env" || low.startsWith(".env.") || low === ".git" || isSecretFolder(seg);
  });
}

function isBlockedEntry(rootReal: string, candidateAbs: string, resolvedAbs: string): boolean {
  if (isSecretWorkspaceRoot(candidateAbs) || isSecretWorkspaceRoot(resolvedAbs)) return true;
  if (hasBlockedSegment(candidateAbs) || hasBlockedSegment(resolvedAbs)) return true;
  if (isSecretWorkspacePath(rootReal, candidateAbs) || isSecretWorkspacePath(rootReal, resolvedAbs)) return true;
  const relCand = path.relative(rootReal, candidateAbs).split(path.sep).join("/");
  const relReal = path.relative(rootReal, resolvedAbs).split(path.sep).join("/");
  const baseCand = path.basename(candidateAbs);
  const baseReal = path.basename(resolvedAbs);
  return isSecretPath(relCand) || isSecretPath(relReal) || isSecretFile(baseCand) || isSecretFile(baseReal)
    || isSecretFolder(baseCand) || isSecretFolder(baseReal);
}

function readHeadBounded(filePath: string, maxBytes: number): string | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, "r");
    const buf = Buffer.allocUnsafe(maxBytes);
    const n = fs.readSync(fd, buf, 0, maxBytes, 0);
    const slice = buf.subarray(0, n);
    if (slice.includes(0)) return null;
    return slice.toString("utf8");
  } catch {
    return null;
  } finally {
    if (fd !== null) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

function safeReadConfined(rootReal: string, filePath: string, maxBytes: number): { text: string | null; escaped?: boolean } {
  try { fs.lstatSync(filePath); } catch { return { text: null }; }
  const confined = resolveWithin(rootReal, filePath);
  if (!confined) return { text: null, escaped: true };
  if (isBlockedEntry(rootReal, filePath, confined)) return { text: null };
  try {
    if (!fs.statSync(confined).isFile()) return { text: null };
  } catch {
    return { text: null };
  }
  return { text: readHeadBounded(confined, maxBytes) };
}

/** Strictly confined Node fs preview walker: checks confinement + every secret rule on every entry & symlink. */
function buildSafePreview(rootReal: string, targetReal: string, maxChars = 6000): string | undefined {
  const chunks: string[] = [];
  let total = 0;
  let filesRead = 0;
  const queue: Array<{ dir: string; depth: number }> = [{ dir: targetReal, depth: 0 }];
  while (queue.length && total < maxChars && filesRead < 40) {
    const { dir, depth } = queue.shift()!;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (total >= maxChars || filesRead >= 40) break;
      if (SKIP_PREVIEW_DIRS.has(entry.name)) continue;
      const child = path.join(dir, entry.name);
      const confined = resolveWithin(rootReal, child);
      if (!confined || isBlockedEntry(rootReal, child, confined)) continue;
      let st: fs.Stats;
      try { st = fs.statSync(confined); } catch { continue; }
      if (st.isDirectory()) {
        if (depth < 4) queue.push({ dir: confined, depth: depth + 1 });
        continue;
      }
      if (!st.isFile() || st.size === 0 || st.size > 128_000 || isMedia(entry.name)) continue;
      const text = readHeadBounded(confined, Math.min(1200, maxChars - total));
      if (!text || !text.trim()) continue;
      const rel = path.relative(targetReal, child).split(path.sep).join("/");
      const block = `--- ${rel} ---\n${text.trim()}\n`;
      chunks.push(block);
      total += block.length;
      filesRead++;
    }
  }
  return chunks.length ? chunks.join("\n").slice(0, maxChars) : undefined;
}

/** Detect SPDX license of a local directory and vet for prompt-injection / tool-poisoning hazards. */
export async function vetLocalTarget(targetDir: string, deps: ScoutDeps = {}): Promise<VetResult> {
  const raw = String(targetDir ?? "").trim();
  const deny = (why: string): VetResult => ({ target: raw, license: null, permissive: false, scanner: "heuristic", warnings: [why], safe: false });
  if (!raw || raw.includes("\0")) return deny("Invalid target path.");

  let real: string;
  let confineRoot: string;
  if (deps.projectRoot) {
    try { confineRoot = fs.realpathSync(deps.projectRoot); } catch { return deny("Workspace root is unavailable."); }
    const confined = resolveWithin(confineRoot, raw);
    if (!confined) return deny("Blocked: target path escapes the active workspace.");
    real = confined;
  } else {
    const abs = path.resolve(raw);
    try { real = fs.realpathSync(abs); } catch { return deny("Target path does not exist."); }
    confineRoot = real;
  }

  const absRaw = path.resolve(deps.projectRoot ?? process.cwd(), raw);
  if (isBlockedEntry(confineRoot, absRaw, real) || isSecretPath(raw.split(path.sep).join("/"))) {
    return deny("Blocked: secret or credential directories cannot be vetted.");
  }
  let stat: fs.Stats;
  try { stat = fs.statSync(real); } catch { return deny("Target path does not exist."); }
  if (!stat.isDirectory()) return deny("Target path must be a directory.");
  const warnings: string[] = [];
  let license: string | null = null;

  const pkgRead = safeReadConfined(confineRoot, path.join(real, "package.json"), 64_000);
  if (pkgRead.escaped) warnings.push("Blocked symlink escaping workspace: package.json.");
  if (pkgRead.text) {
    try {
      const pkg = JSON.parse(pkgRead.text) as { license?: string };
      if (typeof pkg.license === "string") license = pkg.license.trim();
    } catch { /* ignore */ }
  }
  if (!license) {
    for (const f of ["LICENSE", "LICENSE.md", "LICENSE.txt"]) {
      const licRead = safeReadConfined(confineRoot, path.join(real, f), 1200);
      if (licRead.escaped) { warnings.push(`Blocked symlink escaping workspace: ${f}.`); continue; }
      if (!licRead.text) continue;
      if (/MIT License/i.test(licRead.text)) license = "MIT";
      else if (/Apache License[\s\S]{0,60}2\.0/i.test(licRead.text)) license = "Apache-2.0";
      else if (/BSD 3-Clause/i.test(licRead.text)) license = "BSD-3-Clause";
      else if (/ISC License/i.test(licRead.text)) license = "ISC";
      else if (/AFFERO GENERAL PUBLIC LICENSE/i.test(licRead.text)) license = "AGPL-3.0";
      break;
    }
  }
  const permissive = isPermissiveSpdx(license);
  if (!permissive) warnings.push(`License ${license ?? "unknown"} is not a vetted permissive SPDX license (MIT/Apache-2.0/BSD/ISC).`);

  for (const f of ["SKILL.md", "README.md"]) {
    const docRead = safeReadConfined(confineRoot, path.join(real, f), 32_000);
    if (docRead.escaped) { warnings.push(`Blocked symlink escaping workspace: ${f}.`); continue; }
    if (docRead.text && INJECTION_RE.test(docRead.text)) warnings.push(`${f} matched suspicious instruction/shell-pipe pattern.`);
  }

  const preview = buildSafePreview(confineRoot, real);
  return { target: real, license, permissive, scanner: "heuristic", warnings, safe: permissive && warnings.length === 0, ...(preview ? { preview } : {}) };
}
