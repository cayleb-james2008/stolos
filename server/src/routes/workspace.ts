// Read-only workspace file tree, file viewer & git status routes (stub in Lane 0; implemented by Lane 5).
import type http from "node:http";
import type { Runs } from "../run/runs.ts";
import type { Store } from "../store.ts";

export function createWorkspaceRoutes(_deps: { runs: Runs; store: Store }) {
  return async (_req: http.IncomingMessage, _res: http.ServerResponse, _method: string, _url: URL, _parts: string[]): Promise<boolean> => false;
}
