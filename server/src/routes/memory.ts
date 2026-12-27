// 3-Tier Memory & Hindsight HTTP routes + RunHooks wiring (Vault + node:sqlite FTS5 + Hindsight).
import type http from "node:http";
import path from "node:path";
import { readJson, sendJson } from "../http-io.ts";
import {
  formatHindsightBlock, hindsightStatus, recallHindsight, resolveHindsightUrl, retainAsync, retainHindsight,
} from "../memory-hindsight.ts";
import { isTrivialPrompt, MemoryIndex, type IndexKind } from "../memory-index.ts";
import type { TurnContext, TurnOutcome } from "../run/hooks.ts";
import type { Runs } from "../run/runs.ts";
import type { Store } from "../store.ts";
import { vaultFolder } from "../vault-path.ts";

const VALID_KINDS = new Set<IndexKind>(["vault", "skill", "lesson", "run"]);

const isTestEnv = (): boolean => Boolean(process.env.NODE_TEST_CONTEXT || process.execArgv.includes("--test"));

export function createMemoryRoutes({ runs, store, hindsightUrl }: { runs: Runs; store: Store; hindsightUrl?: string }) {
  const index = new MemoryIndex(path.join(store.dir, "memory-index.sqlite"));
  let built = false;

  const currentVault = (): string | null => {
    try { return vaultFolder(store.getVaultPath()); } catch { return null; }
  };

  const currentUrl = (): string => {
    if (hindsightUrl !== undefined) return resolveHindsightUrl(hindsightUrl);
    return resolveHindsightUrl();
  };

  const ensureIndexed = (project?: string) => {
    if (!built) {
      index.reindex({ vault: currentVault(), project, store });
      built = true;
    }
    return index;
  };

  const prevDispose = runs.beforeDispose;
  runs.beforeDispose = async () => {
    index.close();
    await prevDispose();
  };

  // Wire Tier-2 + Tier-3 memory hooks cleanly without clobbering sibling lanes.
  const prevBefore = runs.hooks.beforeTurn;
  const prevAfter = runs.hooks.afterTurn;
  runs.registerHooks({
    resolveMemory: async (ctx: TurnContext) => {
      if (ctx.rec.practice || isTrivialPrompt(ctx.prompt)) return null;
      const idx = ensureIndexed(ctx.project);
      const stats = idx.stats();
      const url = currentUrl();
      const allowLive = hindsightUrl !== undefined || !isTestEnv();
      const recalled = allowLive && url ? await recallHindsight(ctx.prompt, { url }) : null;
      const facts = recalled?.ok ? recalled.facts : [];
      const block = formatHindsightBlock(facts);
      return {
        project: store.getProject(ctx.rec.projectId)?.name,
        lessons: stats.lessons,
        skills: stats.skills,
        notes: facts.length ? [`${facts.length} recalled episodic memories`] : [],
        ...(facts.length ? { hindsight: facts } : {}),
        indexStats: { docs: stats.docs, ms: stats.ms },
        ...(block ? { extraBlocks: [block] } : {}),
      };
    },
    beforeTurn: async (ctx: TurnContext) => {
      await prevBefore(ctx);
      if (ctx.rec.practice || isTrivialPrompt(ctx.prompt)) return;
      const idx = ensureIndexed(ctx.project);
      const stats = idx.stats();
      const url = currentUrl();
      const allowLive = hindsightUrl !== undefined || !isTestEnv();
      if (!allowLive || !url) return;
      const recalled = await recallHindsight(ctx.prompt, { url });
      if (recalled.ok && recalled.facts.length) {
        runs.events.emit(ctx.sessionId, "memory.recalled", {
          hindsight: recalled.facts,
          indexStats: { docs: stats.docs, ms: stats.ms },
        });
      }
    },
    afterTurn: async (ctx: TurnContext, outcome: TurnOutcome) => {
      await prevAfter(ctx, outcome);
      if (ctx.rec.practice || outcome.stopReason !== "end_turn" || isTrivialPrompt(ctx.prompt)) return;
      // Never mutate live Hindsight bank during automated tests unless explicitly pointed at a test mock URL.
      if (hindsightUrl === undefined && isTestEnv()) return;
      const url = currentUrl();
      if (!url) return;
      const events = runs.events.eventsFor(ctx.sessionId);
      const result = events.findLast((e) => e.type === "result" && e.data?.turnId === ctx.turnId);
      const word = String(result?.data?.word ?? "");
      if (word !== "VERIFIED") return;
      const project = store.getProject(ctx.rec.projectId)?.name ?? path.basename(ctx.project);
      const line = String(result?.data?.line ?? "").trim();
      retainAsync({
        content: `[${project}] Verified outcome for "${ctx.prompt.slice(0, 180)}": ${line || "checks passed"}`,
        context: `stolos:${project}`,
        metadata: { project, sessionId: ctx.sessionId, turnId: ctx.turnId, verdict: word },
      }, { url });
    },
  });

  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, url: URL, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "memory") return false;

    if (parts.length === 3 && parts[2] === "status" && method === "GET") {
      const idx = ensureIndexed();
      const health = await hindsightStatus({ url: currentUrl() });
      sendJson(res, 200, { ok: true, vault: currentVault(), index: idx.stats(), hindsight: health });
      return true;
    }

    if (parts.length === 3 && parts[2] === "search" && method === "GET") {
      const q = (url.searchParams.get("q") ?? "").trim();
      if (!q) { sendJson(res, 400, { error: "Missing query parameter q" }); return true; }
      const rawLimit = Number(url.searchParams.get("limit") ?? 8);
      const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(20, Math.floor(rawLimit)) : 8;
      const kindParam = (url.searchParams.get("kind") ?? "").trim() as IndexKind;
      const kinds = VALID_KINDS.has(kindParam) ? [kindParam] : undefined;
      const projectId = url.searchParams.get("projectId") ?? "";
      const projectPath = (projectId && store.getProject(projectId)?.path) || "";
      const idx = ensureIndexed(projectPath || undefined);
      const results = idx.search(q, { kinds, limit });
      const skills = idx.routeSkills(q, { project: projectPath, vault: currentVault(), limit: 3 });
      sendJson(res, 200, { query: q, results, skills, stats: idx.stats() });
      return true;
    }

    if (parts.length === 3 && parts[2] === "hindsight" && method === "GET") {
      const q = (url.searchParams.get("q") ?? "").trim();
      if (!q) { sendJson(res, 400, { error: "Missing query parameter q" }); return true; }
      const rawMax = Number(url.searchParams.get("maxTokens") ?? 700);
      const maxTokens = Number.isFinite(rawMax) && rawMax >= 100 ? Math.min(4096, Math.floor(rawMax)) : 700;
      const force = url.searchParams.get("force") !== "0";
      const recalled = await recallHindsight(q, { url: currentUrl(), maxTokens, force });
      sendJson(res, 200, { query: q, ...recalled });
      return true;
    }

    if (parts.length === 3 && parts[2] === "retain" && method === "POST") {
      const body = await readJson(req);
      const content = typeof body.content === "string" ? body.content.trim() : "";
      if (!content) { sendJson(res, 400, { error: "Missing content" }); return true; }
      const context = typeof body.context === "string" ? body.context.trim() : undefined;
      const rawMeta = body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata as Record<string, unknown> : undefined;
      const metadata = rawMeta ? Object.fromEntries(Object.entries(rawMeta).map(([k, v]) => [k, String(v)])) : undefined;
      const result = await retainHindsight({ content, context, metadata }, { url: currentUrl() });
      sendJson(res, result.ok ? 200 : result.offline ? 503 : 502, result);
      return true;
    }

    if (parts.length === 3 && parts[2] === "reindex" && method === "POST") {
      await readJson(req).catch(() => ({}));
      const stats = index.reindex({ vault: currentVault(), store });
      built = true;
      sendJson(res, 200, { ok: true, stats });
      return true;
    }

    return false;
  };
}
