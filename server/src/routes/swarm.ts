// Swarm board & worktree management API routes (stub in Lane 0; implemented by Lane 4).
import type http from "node:http";
import type { Runs } from "../run/runs.ts";
import type { Store } from "../store.ts";

export function createSwarmRoutes(_deps: { runs: Runs; store: Store }) {
  return async (_req: http.IncomingMessage, _res: http.ServerResponse, _method: string, _url: URL, _parts: string[]): Promise<boolean> => false;
}
