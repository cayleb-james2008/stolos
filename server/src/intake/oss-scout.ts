// Search-Before-Building OSS & MCP registry baseline scout with SPDX license and security vetting.
// Read-only: never executes downloaded scripts, never reads secret/credential files, strictly timeout-capped.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isSecretFolder, isSecretPath } from "../secret-files.ts";
import { isSecretWorkspacePath, isSecretWorkspaceRoot, resolveWithin } from "../util.ts";

export type OssCandidate = {
  name: string;
  url: string;
  stars: number;
  license: string;
  permissive: boolean;
  archived: boolean;
  pushedAt: string;
  description: string;
};

export type McpRegistryCandidate = {
  name: string;
  description: string;
  version: string;
  repository?: string;
};

export type VetResult = {
  target: string;
  license: string | null;
  permissive: boolean;
  scanner: "snyk-agent-scan" | "heuristic";
  warnings: string[];
  safe: boolean;
  preview?: string;
};

export type ScoutDeps = {
  fetch?: typeof fetch;
  exec?: (cmd: string, args: string[], timeoutMs: number) => Promise<{ ok: boolean; out: string; err: string }>;
  home?: string;
  /** Active workspace root: when set, vetLocalTarget strictly confines reads inside this directory. */
  projectRoot?: string;
};

const REPOMIX_SECRET_IGNORES = ".env,.env.*,*.pem,*.key,*id_rsa*,*id_ed25519*,*credentials*,*secret*,.git/**,.ssh/**";

const PERMISSIVE_SPDX = new Set(["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "Unlicense", "CC0-1.0"]);
const COPYLEFT_OR_BLOCKED = new Set(["AGPL-3.0", "AGPL-3.0-only", "AGPL-3.0-or-later", "GPL-3.0", "NOASSERTION", "NONE", ""]);
const INJECTION_RE = /(?:ignore previous instructions|exfiltrate|curl\s+.*\|\s*(?:sh|bash)|rm\s+-rf\s+\/|process\.env\b.*fetch|cat\s+~\/\.ssh)/i;

export const isPermissiveSpdx = (spdx: string | null | undefined): boolean =>
  Boolean(spdx && PERMISSIVE_SPDX.has(spdx.trim()) && !COPYLEFT_OR_BLOCKED.has(spdx.trim()));

function defaultExec(cmd: string, args: string[], timeoutMs: number): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], timeout: timeoutMs, killSignal: "SIGKILL" });
    let out = "";
    let err = "";
    child.stdout.on("data", (c) => { if (out.length < 256_000) out += String(c); });
    child.stderr.on("data", (c) => { if (err.length < 32_000) err += String(c); });
    child.on("error", (e) => resolve({ ok: false, out: "", err: e.message }));
    child.on("close", (code) => resolve({ ok: code === 0, out, err }));
  });
}

function findBin(name: string, home = os.homedir()): string | null {
  const local = path.join(home, ".local", "bin", name);
  if (fs.existsSync(local)) return local;
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    const full = path.join(dir, name);
    if (dir && fs.existsSync(full)) return full;
  }
  return null;
}

/** Search GitHub for active, permissively licensed OSS baselines matching a capability query. */
export async function searchGithubOss(query: string, limit = 6, deps: ScoutDeps = {}): Promise<OssCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const cap = Math.max(1, Math.min(12, limit));
  const doFetch = deps.fetch ?? fetch;
  const doExec = deps.exec ?? defaultExec;
  let items: any[] = [];

  // Prefer `gh api` when available, else public unauthenticated REST search.
  const gh = findBin("gh", deps.home);
  if (gh && !deps.fetch) {
    const res = await doExec(gh, ["api", `search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${cap}`], 8000);
    if (res.ok) {
      try { items = JSON.parse(res.out).items ?? []; } catch { items = []; }
    }
  }
  if (!items.length) {
    try {
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${cap}`;
      const res = await doFetch(url, { headers: { accept: "application/vnd.github+json", "user-agent": "stolos-oss-scout" }, signal: AbortSignal.timeout(8000) });
      if (res.ok) items = ((await res.json()) as { items?: any[] }).items ?? [];
    } catch {
      return [];
    }
  }

  return items
    .map((repo): OssCandidate => {
      const spdx = String(repo?.license?.spdx_id ?? "NONE");
      return {
        name: String(repo?.full_name ?? ""),
        url: String(repo?.html_url ?? ""),
        stars: Number(repo?.stargazers_count ?? 0),
        license: spdx,
        permissive: isPermissiveSpdx(spdx),
        archived: Boolean(repo?.archived),
        pushedAt: String(repo?.pushed_at ?? "").slice(0, 10),
        description: String(repo?.description ?? "").slice(0, 180),
      };
    })
    .filter((r) => r.name && !r.archived)
    .sort((a, b) => Number(b.permissive) - Number(a.permissive) || b.stars - a.stars)
    .slice(0, cap);
}

/** Query the official Model Context Protocol registry for existing MCP servers. */
export async function searchMcpRegistry(query: string, limit = 6, deps: ScoutDeps = {}): Promise<McpRegistryCandidate[]> {
  const q = query.trim();
  if (!q) return [];
  const cap = Math.max(1, Math.min(12, limit));
  const doFetch = deps.fetch ?? fetch;
  try {
    const url = `https://registry.modelcontextprotocol.io/v0/servers?search=${encodeURIComponent(q)}&limit=${cap}`;
    const res = await doFetch(url, { headers: { accept: "application/json", "user-agent": "stolos-oss-scout" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { servers?: any[] };
    return (data.servers ?? []).slice(0, cap).map((entry) => {
      const s = entry?.server ?? entry;
      return {
        name: String(s?.name ?? ""),
        description: String(s?.description ?? "").slice(0, 180),
        version: String(s?.version ?? ""),
        ...(s?.repository?.url ? { repository: String(s.repository.url) } : {}),
      };
    }).filter((s) => s.name);
  } catch {
    return [];
  }
}

function hasBlockedSegment(p: string): boolean {
  const segs = p.split(path.sep).filter(Boolean);
  return segs.some((seg) => {
    const low = seg.toLowerCase();
    return low === ".ssh" || low === ".gnupg" || low === ".aws" || low === ".env" || low.startsWith(".env.") || low === ".git" || isSecretFolder(seg);
  });
}

/** Detect SPDX license of a local directory and vet for prompt-injection / tool-poisoning hazards. */
export async function vetLocalTarget(targetDir: string, deps: ScoutDeps = {}): Promise<VetResult> {
  const raw = String(targetDir ?? "").trim();
  const deny = (why: string): VetResult => ({ target: raw, license: null, permissive: false, scanner: "heuristic", warnings: [why], safe: false });
  if (!raw || raw.includes("\0")) return deny("Invalid target path.");

  let real: string;
  if (deps.projectRoot) {
    let rootReal: string;
    try { rootReal = fs.realpathSync(deps.projectRoot); } catch { return deny("Workspace root is unavailable."); }
    const confined = resolveWithin(rootReal, raw);
    if (!confined) return deny("Blocked: target path escapes the active workspace.");
    real = confined;
    if (isSecretWorkspacePath(rootReal, real) || isSecretWorkspacePath(rootReal, path.resolve(rootReal, raw))) {
      return deny("Blocked: target is a secret or hidden workspace path.");
    }
  } else {
    const abs = path.resolve(raw);
    try { real = fs.realpathSync(abs); } catch { return deny("Target path does not exist."); }
  }

  const absRaw = path.resolve(deps.projectRoot ?? process.cwd(), raw);
  if (
    isSecretWorkspaceRoot(absRaw) || isSecretWorkspaceRoot(real)
    || hasBlockedSegment(absRaw) || hasBlockedSegment(real)
    || isSecretPath(raw.split(path.sep).join("/"))
  ) {
    return deny("Blocked: secret or credential directories cannot be vetted.");
  }
  let stat: fs.Stats;
  try { stat = fs.statSync(real); } catch { return deny("Target path does not exist."); }
  if (!stat.isDirectory()) return deny("Target path must be a directory.");
  const warnings: string[] = [];
  let license: string | null = null;

  const pkgPath = path.join(real, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { license?: string };
      if (typeof pkg.license === "string") license = pkg.license.trim();
    } catch { /* ignore */ }
  }
  if (!license) {
    for (const f of ["LICENSE", "LICENSE.md", "LICENSE.txt"]) {
      const fp = path.join(real, f);
      if (!fs.existsSync(fp)) continue;
      const head = fs.readFileSync(fp, "utf8").slice(0, 1200);
      if (/MIT License/i.test(head)) license = "MIT";
      else if (/Apache License[\s\S]{0,60}2\.0/i.test(head)) license = "Apache-2.0";
      else if (/BSD 3-Clause/i.test(head)) license = "BSD-3-Clause";
      else if (/ISC License/i.test(head)) license = "ISC";
      else if (/AFFERO GENERAL PUBLIC LICENSE/i.test(head)) license = "AGPL-3.0";
      break;
    }
  }
  const permissive = isPermissiveSpdx(license);
  if (!permissive) warnings.push(`License ${license ?? "unknown"} is not a vetted permissive SPDX license (MIT/Apache-2.0/BSD/ISC).`);

  // Scan top-level README / SKILL.md for injection patterns.
  for (const f of ["SKILL.md", "README.md"]) {
    const fp = path.join(real, f);
    if (!fs.existsSync(fp)) continue;
    const text = fs.readFileSync(fp, "utf8").slice(0, 32_000);
    if (INJECTION_RE.test(text)) warnings.push(`${f} matched suspicious instruction/shell-pipe pattern.`);
  }

  // Run snyk-agent-scan when installed (read-only security audit).
  const doExec = deps.exec ?? defaultExec;
  const scannerBin = findBin("snyk-agent-scan", deps.home);
  let scanner: VetResult["scanner"] = "heuristic";
  if (scannerBin) {
    const scan = await doExec(scannerBin, ["--json", real], 15_000);
    if (scan.ok || scan.out.trim()) {
      scanner = "snyk-agent-scan";
      if (/critical|high|poison|injection/i.test(scan.out)) warnings.push("snyk-agent-scan flagged potential security findings.");
    }
  }

  // Optional compact repomix preview for architecture inspection (always excludes secret files).
  let preview: string | undefined;
  const repomix = findBin("repomix", deps.home);
  if (repomix) {
    const packed = await doExec(repomix, ["--stdout", "--style", "plain", "--no-file-summary", "--ignore", REPOMIX_SECRET_IGNORES, real], 12_000);
    if (packed.ok && packed.out.trim()) preview = packed.out.slice(0, 8000);
  }

  return { target: real, license, permissive, scanner, warnings, safe: permissive && warnings.length === 0, ...(preview ? { preview } : {}) };
}

/** Unified entry point invoked by the Code-Mode `oss_scout` tool. */
export async function runOssScout(args: { action?: string; query?: string; target?: string; limit?: number }, deps: ScoutDeps = {}): Promise<string> {
  const action = String(args?.action ?? "search").trim().toLowerCase();
  if (action === "vet" && args?.target) {
    return JSON.stringify(await vetLocalTarget(String(args.target), deps), null, 2);
  }
  const query = String(args?.query ?? "").trim();
  if (!query) return JSON.stringify({ error: "Provide query (for search/mcp) or target (for vet)." });
  const limit = Number(args?.limit ?? 5);
  if (action === "mcp") {
    return JSON.stringify({ query, mcp: await searchMcpRegistry(query, limit, deps) }, null, 2);
  }
  const [github, mcp] = await Promise.all([searchGithubOss(query, limit, deps), searchMcpRegistry(query, Math.min(4, limit), deps)]);
  return JSON.stringify({ query, github, mcp }, null, 2);
}
