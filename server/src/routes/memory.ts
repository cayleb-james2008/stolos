// The /api/memory routes and the run hooks that keep the local search index of notes, skills and earlier runs.
import type http from "node:http";
import path from "node:path";
import { readJson, sendJson } from "../http-io.ts";
import { isTrivialPrompt, MemoryIndex, type IndexKind } from "../memory-index.ts";
import type { TurnContext } from "../run/hooks.ts";
import type { Runs } from "../run/runs.ts";
import type { Store } from "../store.ts";
import { vaultFolder } from "../vault-path.ts";

const VALID_KINDS = new Set<IndexKind>(["vault", "skill", "lesson", "run"]);

export function createMemoryRoutes({ runs, store }: { runs: Runs; store: Store }) {
  const index = new MemoryIndex(path.join(store.dir, "memory-index.sqlite"));
  let built = false;

  const currentVault = (): string | null => {
    try { return vaultFolder(store.getVaultPath()); } catch { return null; }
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

  // Each hook runs after whatever another module registered before it.
  const prevBefore = runs.hooks.beforeTurn;
  runs.registerHooks({
    resolveMemory: async (ctx: TurnContext) => {
      if (ctx.rec.practice || isTrivialPrompt(ctx.prompt)) return;
      const stats = ensureIndexed(ctx.project).stats();
      if (stats.docs > 0) runs.events.emit(ctx.sessionId, "memory.recalled", { indexStats: { docs: stats.docs, ms: stats.ms } });
    },
    beforeTurn: async (ctx: TurnContext) => {
      await prevBefore(ctx);
      if (ctx.rec.practice || isTrivialPrompt(ctx.prompt)) return;
      ensureIndexed(ctx.project);
    },
  });

  return async (req: http.IncomingMessage, res: http.ServerResponse, method: string, url: URL, parts: string[]): Promise<boolean> => {
    if (parts[0] !== "api" || parts[1] !== "memory") return false;

    if (parts.length === 3 && parts[2] === "status" && method === "GET") {
      const idx = ensureIndexed();
      sendJson(res, 200, { ok: true, vault: currentVault(), index: idx.stats() });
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
