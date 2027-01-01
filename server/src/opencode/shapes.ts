// What the parts of this folder hand to each other. OpenCode's own records are read where they are used, field by field.
import { randomInt } from "node:crypto";
import type { DiffPreview, FleetEvent, ToolState } from "../types.ts";

export type { DiffPreview, FleetEvent, ToolState };
export type FileStatus = { file: string; patch?: string; additions?: number; deletions?: number; status?: string };
export type Helper = {
  id: string; name: string; role: string; task: string; state: "working" | "done" | "failed" | "stopped";
  startedAt: number; endedAt?: number; doing?: string; report?: string; steps: number; ran?: string;
  /** Here it may work on after the answer that sent it out, and be stopped by itself. */
  background: true;
  stops: true;
};
/** An id as OpenCode makes them: the newest sorts first. */
export function chatId(now = Date.now()): string {
  const time = (~(BigInt(now) * 4096n + BigInt(randomInt(4096))) & 0xffffffffffffn).toString(16).padStart(12, "0");
  const letters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  return "ses_" + time + Array.from({ length: 14 }, () => letters[randomInt(62)]).join("");
}
/** One model of OpenCode as Stolos writes it down: "provider/model". A model's own name may hold a slash. */
export const modelKey = (m: any): string | undefined => (m?.providerID && m?.id ? m.providerID + "/" + m.id : undefined);
export const modelOf = (key: string | undefined, effort?: string) => {
  const at = key?.indexOf("/") ?? -1;
  return at > 0 ? { providerID: key!.slice(0, at), id: key!.slice(at + 1), ...(effort ? { variant: effort } : {}) } : null;
};