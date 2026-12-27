// Search-Before-Building OSS & MCP registry baseline scout with SPDX license and security vetting.
// Read-only: never executes downloaded scripts, never reads secret/credential files, strictly timeout-capped.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isPermissiveSpdx, vetLocalTarget } from "./oss-vet.ts";

export { isPermissiveSpdx, vetLocalTarget };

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
