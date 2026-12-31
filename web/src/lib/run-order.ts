// The order of the runs in the list: what waits for him first, then the latest.
import type { ProjectRec, SessionRec } from "./types.ts";

export const byAttention = (a: SessionRec, b: SessionRec): number =>
  Number(b.status === "attention") - Number(a.status === "attention") || b.updatedAt - a.updatedAt;

/** The run above or below the open one, in the order the list shows them; round at the ends. */
export function neighbour(projects: ProjectRec[], sessions: SessionRec[], openId: string | null, step: 1 | -1): string | null {
  const order = [...projects.map((p) => sessions.filter((s) => s.projectId === p.id)), sessions.filter((s) => s.noProject)].flatMap((group) => group.sort(byAttention));
  if (!order.length) return null;
  const at = order.findIndex((s) => s.id === openId);
  return order[at < 0 ? 0 : (at + step + order.length) % order.length]!.id;
}
