// One practice run: a copy of the project, and a hidden run on it that is a normal Run in every other way.
import fs from "node:fs";
import path from "node:path";
import type { Runs } from "../run/runs.ts";
import { forgetProject } from "../box.ts";
import type { FleetEvent, SessionRec } from "../types.ts";
import type { Form } from "./types.ts";
import { TOKENS_A_DAY } from "./odds.ts";
import { uid } from "../util.ts";
import { practiceRoot, removeFolder } from "./leftovers.ts";
import { stage } from "./stage.ts";
import { checkouts } from "./worktrees.ts";

/** A run that did not come to a normal end says nothing about a rule. */
export class Interrupted extends Error {}
/** The free service refused the call, or its free limit is used up: practice waits quietly. */
export class Refused extends Error {}

/** The model to practise with: the one of the original run. */
export type Model = Pick<SessionRec, "connection" | "model" | "effort">;
export type Source = { projectId: string; path: string };
export type Copy = { dir: string; source: Source };

/** Run `work` on a fresh copy in the given snapshot state; the copy is gone afterwards. */
export async function withCopy<T>(runs: Runs, source: Source, tree: string, signal: AbortSignal, work: (copy: Copy) => Promise<T>): Promise<T> {
  const folder = path.join(practiceRoot(runs.store.dir), uid("copy"));
  const dir = path.join(folder, path.basename(source.path));
  let real = dir;
  try {
    await stage({ source: source.path, tree, dest: dir, snapshots: runs.snapshots, signal });
    real = fs.realpathSync(dir);
    return await work({ dir: real, source });
  } finally {
    await runs.snapshots.forget(real);
    forgetProject(real);
    removeFolder(folder);
  }
}

export type Ran = { reply: string; events: FleetEvent[] };

/** What the engine says a run used; nothing when it does not say. */
export function tokensOf(events: FleetEvent[]): number {
  const usage = events.findLast((e) => e.type === "turn.ended")?.data.usage as { totalTokens?: number; inputTokens?: number; outputTokens?: number } | null | undefined;
  return Number(usage?.totalTokens ?? (usage?.inputTokens ?? 0) + (usage?.outputTokens ?? 0)) || 0;
}

/** Send one message to a hidden run in the copy, with exactly these rules. A `bare` run (coach, judge) gets no
 *  rules and no reminder. */
export async function rehearse(runs: Runs, copy: Copy, opts: { message: string; rules: string[]; bare?: true; form?: { kind: Form; text: string; path: string }; model: Model; signal: AbortSignal }): Promise<Ran> {
  const { store } = runs;
  const { signal } = opts;
  signal.throwIfAborted();
  if (runs.learned.today().tokens >= TOKENS_A_DAY) throw new Refused("Practice has spent today's token limit.");
  const project = store.addHiddenProject(copy.dir);
  const now = Date.now();
  const rec: SessionRec = {
    ...opts.model, id: uid("ses"), projectId: project.id, fxSessionId: null, title: "Practice", createdAt: now, updatedAt: now,
    status: "idle", mode: "auto", turns: 0, hidden: true, practice: { rules: opts.rules, memoryOf: copy.source.projectId, hide: checkouts(copy.source.path), ...(opts.bare ? { bare: true } : {}), ...(opts.form ? { form: opts.form } : {}) },
  };
  store.addSession(rec);
  let gone: Promise<unknown> | null = null;
  const end = () => (gone ??= runs.remove(rec.id));
  // Ending the run stops its turn, closes its box and everything in it.
  const stop = () => void end().catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  try {
    await runs.rehearse(rec.id, opts.message);
    signal.throwIfAborted();
    const events = runs.events.eventsFor(rec.id);
    // A free model that switched during this run is the model the result came from: keep the caller's model in step.
    const used = store.getSession(rec.id);
    if (used?.model && opts.model.model !== used.model) {
      opts.model.model = used.model;
      if (used.connection) opts.model.connection = used.connection;
    }
    const ended = events.findLast((e) => e.type === "turn.ended")?.data.stopReason;
    const limit = events.findLast((e) => e.type === "result")?.data.limit;
    if (ended === "refusal" || limit) throw new Refused("The free model refused the request.");
    if (ended !== "end_turn") throw new Interrupted("The practice run did not come to its end (" + String(ended) + ").");
    const reply = events.filter((e) => e.type === "message.delta" && e.data.role === "agent").map((e) => String(e.data.text)).join("");
    return { reply, events };
  } finally {
    signal.removeEventListener("abort", stop);
    runs.learned.addTokens(tokensOf(runs.events.eventsFor(rec.id)));
    await end();
    store.removeProject(project.id);
    for (const name of ["runs", "tmp"]) removeFolder(path.join(store.dir, name, rec.id));
  }
}
