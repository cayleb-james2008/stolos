// Mid-job search and long-run summary picking, both on the same picker and index as the message picker.
import { logOffered } from "./picker-log.ts";
import { pickForMessage, type PickOptions, type PickStore } from "./picker-sources.ts";
import { isFollowUp, type Offered } from "./picker.ts";
import { MemoryIndex, type IndexHit } from "./memory-index.ts";
import type { FleetEvent } from "./types.ts";
import type { Shared } from "./run/shared.ts";

export type PickHost = {
  store?: PickStore & { dir?: string; getVaultPath?: () => string | null | undefined };
  learned?: { textFor?: (projectId: string) => string[] };
  servers?: { cached?: () => NonNullable<PickOptions["servers"]> };
  project: string;
  projectId: string;
  sessionId: string;
  turnId: string;
  excludeSessionId: string;
};

export function hostOf(shared: Pick<Shared, "store" | "learned" | "servers">, projectId: string, projectPath: string, sessionId: string, turnId: string): PickHost {
  return { store: shared.store, learned: shared.learned, servers: shared.servers, project: projectPath, projectId, sessionId, turnId, excludeSessionId: sessionId };
}

function optsOf(host: PickHost): PickOptions {
  return {
    project: host.project,
    vault: host.store?.getVaultPath?.() ?? null,
    learned: host.learned?.textFor?.(host.projectId) ?? [],
    store: host.store,
    projectId: host.projectId,
    excludeSessionId: host.excludeSessionId,
    servers: host.servers?.cached?.() ?? [],
  };
}

function logPick(dir: string | undefined, host: PickHost, message: string, offered: Offered, stage: "search" | "summary"): void {
  if (!dir) return;
  logOffered(dir, { sessionId: host.sessionId, turnId: host.turnId, projectId: host.projectId, message, offered, stage });
}

function where(item: Offered["items"][number]): string {
  if (!item.path) return "";
  return item.kind === "run" ? " (run " + item.path + ")" : " (at " + item.path + ")";
}

function lines(offered: Offered): string[] {
  return offered.items.map((item) => "- [" + item.kind + "] " + item.title + where(item) + " — " + item.excerpt + " [" + (item.hint ? "pattern" : "match") + "]");
}

function searchAnswer(offered: Offered): string {
  if (!offered.items.length) return "Nothing in past runs, project notes, lessons or skills fits that. Try other words.";
  return "Found for this search (open what fits, ignore what does not):\n" + lines(offered).join("\n");
}

/** The agent's own mid-job search. Same sources, index and words-plus-meaning picker as the message picker. */
export function searchForRun(query: string, host: PickHost): string {
  const clean = query.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!clean) return "Give a few words to search for.";
  try {
    const offered = pickForMessage(clean, optsOf(host));
    logPick(host.store?.dir, host, clean, offered, "search");
    return searchAnswer(offered);
  } catch {
    return "Search is not possible right now. Go on without it.";
  }
}

/** Direct Tier-2 FTS5 search over vault, skills, lessons, and recent runs for API/UI callers. */
export function searchIndex(index: MemoryIndex, query: string, limit = 8): IndexHit[] {
  const clean = query.replace(/\s+/g, " ").trim().slice(0, 300);
  return clean ? index.search(clean, { limit }) : [];
}

/** The newest request of the run that asks for something, not a short answer to it. */
export function runWords(log: FleetEvent[]): string {
  for (let i = log.length - 1; i >= 0; i--) {
    const ev = log[i]!;
    if (ev.type !== "user.message" && ev.type !== "turn.steered") continue;
    const text = typeof ev.data?.text === "string" ? ev.data.text.trim() : "";
    if (!text || isFollowUp(text)) continue;
    return text.slice(0, 6000);
  }
  return "";
}

export function keptNote(offered: Offered): string {
  if (!offered.items.length) return "";
  return "[Stolos, not the user] STILL FITS THIS RUN (at most three; picked again so it is not lost to length; open and use what fits, ignore what does not):\n" + lines(offered).join("\n");
}

/** Picks again for the summary of a long run, so the fitting skill, note or lesson stays beside it. */
export function keptForSession(log: FleetEvent[], host: PickHost): string {
  const query = runWords(log);
  if (!query) return "";
  try {
    const offered = pickForMessage(query, optsOf(host));
    logPick(host.store?.dir, host, query, offered, "summary");
    return keptNote(offered);
  } catch {
    return "";
  }
}
