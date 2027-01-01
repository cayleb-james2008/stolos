// The runs whose memory he asked to free: their rows say that it began, and then that it is done.
import { useSyncExternalStore } from "react";

const DONE_MS = 6000;
const rows = new Map<string, "busy" | "done">();
const watchers = new Set<() => void>();
const set = (id: string, state: "busy" | "done" | null): void => {
  if (state) rows.set(id, state);
  else rows.delete(id);
  watchers.forEach((look) => look());
};
const watch = (look: () => void) => (watchers.add(look), () => void watchers.delete(look));

export const useFreeing = (id: string) => useSyncExternalStore(watch, () => rows.get(id));

/** Marks the run while `ask` is under way; `ask` says whether it worked. */
export async function freeing(id: string, ask: () => Promise<boolean>): Promise<boolean> {
  set(id, "busy");
  const ok = await ask();
  set(id, ok ? "done" : null);
  if (ok) setTimeout(() => rows.get(id) === "done" && set(id, null), DONE_MS);
  return ok;
}
