// ACP adapter registry, binary resolution and fast model discovery for opencode & fx google.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveRealExecutable } from "../box-acp.ts";
import { findClaude } from "../claude/program.ts";
import { efforts, preferredFirst, type Model } from "../model-catalog.ts";
import { resolveFxPath } from "../run/fx.ts";
import type { EngineKind } from "../types.ts";

export type AdapterSpec = {
  engine: EngineKind;
  command: string;
  baseArgs: string[];
  env?: Record<string, string>;
  supportsHttpMcp: boolean;
};

function isExecutable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function findBinary(candidates: (string | undefined)[], env: NodeJS.ProcessEnv = process.env): string | null {
  for (const raw of candidates) {
    if (!raw) continue;
    if (raw.includes("/")) {
      if (isExecutable(raw)) return raw;
      continue;
    }
    for (const dir of (env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
      const full = path.join(dir, raw);
      if (isExecutable(full)) return full;
    }
  }
  return null;
}

/** Resolve an ACP engine adapter binary + base invocation args, or null if not installed. */
export function resolveAdapter(
  engine: EngineKind,
  opts: { fxPath?: string; permission?: "full-access" | "ask"; env?: NodeJS.ProcessEnv; home?: string } = {},
): AdapterSpec | null {
  const env = opts.env ?? process.env;
  const home = opts.home ?? os.homedir();
  const localBin = (name: string) => path.join(home, ".local/bin", name);

  if (engine === "fx") {
    const cmd = opts.fxPath || resolveFxPath();
    const found = findBinary([cmd, localBin("fx"), "/usr/local/bin/fx", "/usr/bin/fx", "fx"], env);
    if (!found) return null;
    return {
      engine,
      command: found,
      baseArgs: ["acp", "--permission-mode", opts.permission ?? "full-access"],
      supportsHttpMcp: true,
    };
  }
  const safeEnv = {
    UV_NO_SYNC: "1",
    UV_OFFLINE: "1",
    FLEET_UI_DISABLE: "1",
    HARNESS_RESEARCH_DISABLED: "1",
  };
  if (engine === "opencode") {
    const found = findBinary([env.FLEET_IDE_OPENCODE, localBin("opencode"), path.join(home, ".opencode/bin/opencode"), "opencode"], env);
    if (!found) return null;
    return {
      engine,
      command: found,
      baseArgs: ["acp"],
      env: { ...safeEnv, OPENCODE_CONFIG_CONTENT: JSON.stringify({ plugin: [], mcp: {} }), OPENCODE_DISABLE_AUTOUPDATE: "1" },
      supportsHttpMcp: true,
    };
  }
  if (engine === "claude") {
    const found = findBinary([env.FLEET_IDE_CLAUDE_ACP, localBin("claude-agent-acp"), "claude-agent-acp"], env);
    if (!found) return null;
    const claudeBin = findClaude();
    return {
      engine,
      command: found,
      baseArgs: [],
      env: { ...safeEnv, ...(claudeBin ? { CLAUDE_CODE_EXECUTABLE: resolveRealExecutable(claudeBin) } : {}) },
      supportsHttpMcp: true,
    };
  }
  if (engine === "codex") {
    const found = findBinary([env.FLEET_IDE_CODEX_ACP, localBin("codex-acp"), "codex-acp"], env);
    if (!found) return null;
    return { engine, command: found, baseArgs: [], env: safeEnv, supportsHttpMcp: true };
  }
  if (engine === "pi") {
    const found = findBinary([env.FLEET_IDE_PI_ACP, localBin("pi-acp"), "pi-acp"], env);
    if (!found) return null;
    return { engine, command: found, baseArgs: [], env: safeEnv, supportsHttpMcp: false };
  }
  if (engine === "gemini") {
    const found = findBinary([env.FLEET_IDE_GEMINI, localBin("gemini"), "gemini"], env);
    if (!found) return null;
    return { engine, command: found, baseArgs: ["--acp"], env: safeEnv, supportsHttpMcp: true };
  }
  return null;
}

/** Fast non-spawning inventory of installed ACP adapters on this machine. */
export function installedAdapters(env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): Record<EngineKind, string | null> {
  const kinds: EngineKind[] = ["fx", "opencode", "claude", "codex", "pi", "gemini"];
  return Object.fromEntries(kinds.map((k) => [k, resolveAdapter(k, { env, home })?.command ?? null])) as Record<EngineKind, string | null>;
}

const OPENCODE_PRIORITY_PREFIXES = [
  "google-ai-plan/",
  "opencode/",
  "opencode-go/",
  "claude-agent/",
  "openai/",
  "nvidia/",
  "qwen4-local/",
  "nemochonk-local/",
  "openrouter/",
];

const OPENCODE_FREE_PROVIDERS = new Set(["nvidia", "qwen4-local", "nemochonk-local"]);

/** True when an OpenCode model id represents a zero-cost route (never a paid plan or metered API). */
export function isOpencodeFreeId(id: string): boolean {
  const slash = id.indexOf("/");
  if (slash < 0) return /(-|:)free$/.test(id);
  const prov = id.slice(0, slash);
  const rest = id.slice(slash + 1);
  if (prov === "opencode") return /(-|:)free$/.test(rest);
  if (prov === "openrouter") return rest.endsWith(":free");
  if (OPENCODE_FREE_PROVIDERS.has(prov) || prov.endsWith("-local")) return true;
  return false;
}

function prettyOpencodeModel(id: string): string {
  const parts = id.split("/");
  if (parts.length < 2) return id;
  const prov = parts[0]!;
  const rest = parts.slice(1).join("/");
  return `${rest} (${prov})`;
}

/** His plans and free models first, and of the large catalogs only a few. */
export function rankOpencodeIds(ids: string[], max: number): string[] {
  const scored = ids.map((id) => {
    const idx = OPENCODE_PRIORITY_PREFIXES.findIndex((p) => id.startsWith(p));
    const free = isOpencodeFreeId(id);
    const tier = idx >= 0 ? idx : OPENCODE_PRIORITY_PREFIXES.length;
    return { id, tier, free };
  });
  scored.sort((a, b) => a.tier - b.tier || (b.free ? 1 : 0) - (a.free ? 1 : 0) || a.id.localeCompare(b.id));

  // Cap large catalogs (like openrouter's 358 models) while keeping all daily-driver & free models.
  const perProv = new Map<string, number>();
  const picked: string[] = [];
  for (const item of scored) {
    const prov = item.id.split("/")[0]!;
    const limit = prov === "openrouter" ? 8 : prov === "ollama-cloud" ? 4 : 16;
    const seen = perProv.get(prov) ?? 0;
    if (seen >= limit) continue;
    perProv.set(prov, seen + 1);
    picked.push(item.id);
    if (picked.length >= max) break;
  }
  return picked;
}

/** Parse `opencode models` stdout into a curated, priority-sorted Model list (capped for crisp UI). */
export function parseOpencodeModelLines(stdout: string, maxModels = 60): Model[] {
  const ids = [...new Set(
    stdout
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.includes("/") && !l.startsWith("[") && !/\s/.test(l)),
  )];
  return rankOpencodeIds(ids, maxModels).map((id) => ({
    id, name: prettyOpencodeModel(id), efforts: ["minimal", "low", "medium", "high", "xhigh"], context: null, output: null, pictures: true, responses: false, free: isOpencodeFreeId(id),
  }));
}

function runText(cmd: string, args: string[], env: NodeJS.ProcessEnv, timeoutMs: number): Promise<string> {
  return new Promise((done) => {
    const child = spawn(cmd, args, { env, stdio: ["ignore", "pipe", "ignore"], timeout: timeoutMs, killSignal: "SIGKILL" });
    let out = "";
    child.stdout.on("data", (c) => (out += String(c)));
    child.on("error", () => done(""));
    child.on("close", () => done(out));
  });
}

export async function discoverOpencodeModels(bin: string, env: NodeJS.ProcessEnv = process.env): Promise<Model[]> {
  const out = await runText(bin, ["models"], env, 8_000);
  return out ? parseOpencodeModelLines(out) : [];
}

/** Query fx's built-in `google` (Google AI Ultra) model catalog. */
export async function discoverFxGoogleModels(fxBin: string, env: NodeJS.ProcessEnv = process.env): Promise<Model[]> {
  const out = await runText(fxBin, ["models", "--json"], { ...env, FX_PROVIDER: "google" }, 6_000);
  if (!out.trim()) return [];
  try {
    const parsed = JSON.parse(out) as { models?: any[] };
    const list = Array.isArray(parsed.models) ? parsed.models : [];
    return preferredFirst(
      list.map((m) => ({
        id: String(m.id),
        name: String(m.name ?? m.id),
        efforts: efforts(m.efforts ?? m.reasoning_efforts),
        context: typeof m.context_window === "number" ? m.context_window : 1_048_576,
        output: typeof m.max_output_tokens === "number" ? m.max_output_tokens : null,
        pictures: true,
        responses: false,
        free: false,
      })),
    );
  } catch {
    return [];
  }
}
