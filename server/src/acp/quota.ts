// ACP v1 quota/status & auth/status probing, normalization, and ACP connection info builder.
import { existsSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { bundled, type Model, type ModelInfo } from "../model-catalog.ts";
import { RpcProcess } from "../rpc.ts";
import type { EngineKind, QuotaMeter } from "../types.ts";
import { APP_VERSION } from "../version.ts";
import { resolveAdapter } from "./adapters.ts";

export type AcpConnId = "opencode" | "google" | "codex" | "pi" | "gemini";

export type AcpProbeSnapshot = {
  authState: "authenticated" | "unauthenticated" | "unknown";
  quota: QuotaMeter[];
  note?: string;
};

/** Parse ACP `quota/status` (`{ pools: [{ poolId, state, meters: [...] }] }`) into Stolos QuotaMeter[]. */
export function normalizeAcpQuota(raw: unknown): QuotaMeter[] {
  if (!raw || typeof raw !== "object") return [];
  const pools = (raw as { pools?: unknown }).pools;
  if (!Array.isArray(pools)) return [];
  const out: QuotaMeter[] = [];
  for (const pool of pools) {
    if (!pool || typeof pool !== "object") continue;
    const meters = (pool as { meters?: unknown }).meters;
    if (!Array.isArray(meters)) continue;
    for (const m of meters) {
      if (!m || typeof m !== "object") continue;
      const meter = m as Record<string, unknown>;
      const pct = typeof meter.usedPercent === "number"
        ? meter.usedPercent
        : typeof meter.percent === "number"
          ? meter.percent
          : typeof meter.utilization === "number"
            ? meter.utilization
            : null;
      if (pct === null || !Number.isFinite(pct)) continue;
      const label = String(meter.label ?? meter.meterId ?? (pool as any).label ?? (pool as any).poolId ?? "Usage");
      const resetsAt = typeof meter.resetsAt === "string"
        ? meter.resetsAt
        : typeof meter.resets_at === "string"
          ? meter.resets_at
          : "";
      out.push({ label, percent: Math.max(0, Math.min(100, Math.round(pct))), resetsAt });
    }
  }
  return out;
}

/** Merge multiple QuotaMeter lists without duplicating labels (first occurrence wins). */
export function mergeQuotaMeters(...groups: (QuotaMeter[] | undefined)[]): QuotaMeter[] {
  const seen = new Set<string>();
  const out: QuotaMeter[] = [];
  for (const group of groups) {
    for (const m of group ?? []) {
      const key = m.label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(m);
    }
  }
  return out;
}

/** Short-lived ACP handshake (`initialize` -> `auth/status` + `quota/status`); never reads credential files. */
export async function probeAcpQuota(opts: {
  command: string;
  args?: string[];
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}): Promise<AcpProbeSnapshot> {
  const timeoutMs = opts.timeoutMs ?? 6_000;
  const rpc = new RpcProcess("acp-quota-probe", {
    command: opts.command,
    args: opts.args ?? [],
    cwd: opts.cwd ?? os.tmpdir(),
    ...(opts.env ? { env: opts.env } : {}),
  });
  rpc.onRequest = (_m, _p, id) => rpc.respondError(id, -32601, "Probe only");
  try {
    const init = await rpc.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } },
        clientInfo: { name: "fleet-ide", title: "Stolos", version: APP_VERSION },
      },
      timeoutMs,
    );
    const caps = init?.agentCapabilities ?? {};
    const authPromise = caps?.auth?.status || caps?._meta?.authStatus
      ? rpc.request("auth/status", {}, Math.min(timeoutMs, 3_500)).catch(() => null)
      : Promise.resolve(null);
    const quotaPromise = caps?.quota
      ? rpc.request("quota/status", {}, Math.min(timeoutMs, 3_500)).catch(() => null)
      : Promise.resolve(null);
    const [authRes, quotaRes] = await Promise.all([authPromise, quotaPromise]);
    const rawState = String(authRes?.state ?? "unknown").toLowerCase();
    const authState: AcpProbeSnapshot["authState"] =
      rawState === "authenticated" ? "authenticated" : rawState === "unauthenticated" ? "unauthenticated" : "unknown";
    const quota = normalizeAcpQuota(quotaRes);
    const exhausted = quota.find((m) => m.percent >= 100);
    return {
      authState,
      quota,
      ...(exhausted ? { note: `The limit for ${exhausted.label.toLowerCase()} is used up.` } : {}),
    };
  } catch (err) {
    return { authState: "unknown", quota: [], note: String((err as Error).message || err) };
  } finally {
    await rpc.close().catch(() => {});
  }
}

export type AcpConnView = {
  id: AcpConnId;
  name: string;
  engine: EngineKind;
  state: "ready" | "signed-out";
  /** The program it runs on is not on this computer. */
  missing?: boolean;
  note?: string;
  models: ModelInfo[];
  usage?: QuotaMeter[];
  quota?: QuotaMeter[];
};

const strip = (list: Model[]): ModelInfo[] => list.map(({ output: _, responses: __, ...shown }) => shown);

/** Build ConnectionInfo for an ACP/CLI-backed provider without ever reading credential contents. */
export async function buildAcpConnectionInfo(
  id: AcpConnId,
  ctx: {
    env: Record<string, string | undefined>;
    signedInFx: boolean;
    catalog: (id: AcpConnId) => Promise<Model[]>;
    codexQuota: (cmd: string) => Promise<QuotaMeter[]>;
  },
): Promise<AcpConnView> {
  const home = os.homedir();
  if (id === "opencode") {
    const adapter = resolveAdapter("opencode", { env: ctx.env, home });
    const ready = Boolean(adapter && (existsSync(join(home, ".local/share/opencode")) || existsSync(join(home, ".config/opencode"))));
    return {
      id, name: "OpenCode", engine: "opencode", state: ready ? "ready" : "signed-out",
      note: ready ? undefined : "Install OpenCode and sign in to a provider.",
      ...(adapter ? {} : { missing: true }),
      models: strip(ready ? await ctx.catalog("opencode") : bundled("opencode")),
    };
  }
  if (id === "google") {
    const fx = resolveAdapter("fx", { env: ctx.env, home });
    const signedIn = Boolean(fx && (existsSync(join(home, ".fx/google-auth.json")) || ctx.env.GEMINI_API_KEY));
    return {
      id, name: "Google AI", engine: "fx", state: signedIn ? "ready" : "signed-out",
      note: signedIn ? undefined : (fx ? "Run" : "Install fx, then run") + " `fx login google` to connect your Google AI Ultra plan.",
      ...(fx ? {} : { missing: true }),
      models: strip(signedIn ? await ctx.catalog("google") : bundled("google")),
    };
  }
  if (id === "codex") {
    const adapter = resolveAdapter("codex", { env: ctx.env, home });
    const ready = Boolean(adapter && (existsSync(join(home, ".codex")) || ctx.signedInFx));
    const quota = ready && adapter ? await ctx.codexQuota(adapter.command) : [];
    const spent = quota.find((m) => m.percent >= 100);
    return {
      id, name: "Codex", engine: "codex", state: ready ? "ready" : "signed-out",
      note: !ready ? "Install codex-acp and sign in with Codex." : spent ? `The limit for ${spent.label.toLowerCase()} is used up.` : undefined,
      ...(adapter ? {} : { missing: true }),
      models: strip(bundled("codex")),
      ...(quota.length ? { usage: quota, quota } : {}),
    };
  }
  if (id === "pi") {
    const adapter = resolveAdapter("pi", { env: ctx.env, home });
    const models = strip(await ctx.catalog("pi"));
    const ready = Boolean(adapter && existsSync(join(home, ".pi/agent/auth.json")) && models.length > 0);
    return { id, name: "Pi", engine: "pi", state: ready ? "ready" : "signed-out", note: ready ? undefined : (adapter ? "Run" : "Install pi, then run") + " `pi auth` to configure a model provider.", ...(adapter ? {} : { missing: true }), models };
  }
  const adapter = resolveAdapter("gemini", { env: ctx.env, home });
  const ready = Boolean(adapter && (existsSync(join(home, ".gemini/oauth_creds.json")) || ctx.env.GEMINI_API_KEY));
  return {
    id, name: "Gemini CLI", engine: "gemini", state: ready ? "ready" : "signed-out",
    note: ready ? undefined : (adapter ? "Run" : "Install Gemini CLI, then run") + " `gemini` once to sign in with Google.",
    ...(adapter ? {} : { missing: true }),
    models: strip(bundled("gemini")),
  };
}
