import fs from "node:fs";
import path from "node:path";
import type http from "node:http";
import type { Store } from "../store.ts";
import { decodeParam, sendJson } from "../http-io.ts";
import { hasHiddenSegment, listProjectFolder, projectRelative, readProjectFile, requestedHasHiddenSegment } from "../project-files.ts";
import { isSecretWorkspacePath, resolveWithin } from "../util.ts";
import { searchWorkspace } from "../search.ts";

export type ProjectRoutesContext = {
  store: Store;
};

export type ProjectRouteHandler = (
  method: string,
  url: URL,
  parts: string[],
  res: http.ServerResponse,
) => Promise<boolean>;

export function createProjectRoutes({ store }: ProjectRoutesContext): ProjectRouteHandler {
  return async (method, url, parts, res) => {
    const reply = (status: number, body: unknown): true => {
      sendJson(res, status, body);
      return true;
    };

    if (parts[0] === "api" && parts[1] === "projects" && parts[2] && (parts[3] === "files" || parts[3] === "file") && parts.length === 4 && method === "GET") {
      const id = decodeParam(parts[2]);
      if (id === null) return reply(400, { error: "Bad project id" });
      const project = store.getProject(id);
      if (!project) return reply(404, { error: "Unknown project" });
      const requested = url.searchParams.get("path") || "";
      if (requestedHasHiddenSegment(project.path, requested)) {
        return reply(400, { error: "Hidden paths are not previewed" });
      }
      const abs = resolveWithin(project.path, requested);
      if (!abs) return reply(400, { error: "Path must be inside the workspace" });
      if (hasHiddenSegment(projectRelative(project.path, abs))) {
        return reply(400, { error: "Hidden paths are not previewed" });
      }
      if (isSecretWorkspacePath(project.path, abs) || isSecretWorkspacePath(project.path, path.resolve(project.path, requested))) {
        return reply(400, { error: "Secret files are not previewed" });
      }
      let st: fs.Stats;
      try {
        st = fs.statSync(abs);
      } catch {
        return reply(404, { error: "Path not found" });
      }
      if (parts[3] === "files") {
        if (!st.isDirectory()) return reply(400, { error: "Not a directory" });
        try {
          return reply(200, listProjectFolder(project.path, abs));
        } catch {
          return reply(403, { error: "Cannot read folder" });
        }
      }
      try {
        return reply(200, readProjectFile(project.path, abs));
      } catch (err: any) {
        if (typeof err?.status === "number") throw err;
        return reply(403, { error: "Cannot read file" });
      }
    }

    if (parts[0] === "api" && parts[1] === "projects" && parts[2] && parts[3] === "search" && parts.length === 4 && method === "GET") {
      const id = decodeParam(parts[2]);
      if (id === null) return reply(400, { error: "Bad project id" });
      const project = store.getProject(id);
      if (!project) return reply(404, { error: "Unknown project" });
      const q = url.searchParams.get("q") || "";
      if (q.length > 200) return reply(400, { error: "Search query is too long" });
      const found = await searchWorkspace(project.path, q);
      return reply(200, found);
    }

    return false;
  };
}
