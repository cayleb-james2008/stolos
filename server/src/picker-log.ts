// What the picker offered, what the agent opened, and how the job ended. One private JSON line each,
// under <data>/picker.jsonl, so later steps can learn from real messages.
import path from "node:path";
import { appendPrivateFileSync } from "./util.ts";
import type { Offered } from "./picker.ts";

export type OfferedRow = {
  t: "offered";
  at: number;
  sessionId: string;
  turnId: string;
  projectId: string;
  message: string;
  /** Absent for the message picker; search is the agent's mid-job search, summary is a long run picked again. */
  stage?: "search" | "summary";
  ms: number;
  offered: Array<{ id: string; kind: string; title: string; path?: string; score: number; lexical: number; semantic: number; hint: boolean }>;
};
export type OpenedRow = { t: "opened"; at: number; sessionId: string; turnId: string; id: string; how: string };
export type EndedRow = { t: "ended"; at: number; sessionId: string; turnId: string; word: string; line?: string; stopReason?: string };

type Pending = { at: number; turnId: string; items: Offered["items"]; opened: Set<string> };

const pending = new Map<string, Pending>();

const fileOf = (dir: string) => path.join(dir, "picker.jsonl");
const oneLine = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);
const append = (dir: string, row: object) => {
  try {
    appendPrivateFileSync(fileOf(dir), JSON.stringify(row) + "\n");
  } catch {
    // the log must never break a run
  }
};

const merge = (a: Offered["items"], b: Offered["items"]): Offered["items"] => {
  const out = [...a];
  for (const item of b) if (!out.some((x) => x.id === item.id)) out.push(item);
  return out;
};

export function logOffered(dir: string, o: { sessionId: string; turnId: string; projectId: string; message: string; offered: Offered; stage?: "search" | "summary" }): void {
  const row: OfferedRow = {
    t: "offered",
    at: Date.now(),
    sessionId: o.sessionId,
    turnId: o.turnId,
    projectId: o.projectId,
    message: oneLine(o.message, 1000),
    ...(o.stage ? { stage: o.stage } : {}),
    ms: Math.round(o.offered.ms * 100) / 100,
    offered: o.offered.items.map((i) => ({
      id: i.id,
      kind: i.kind,
      title: i.title,
      ...(i.path ? { path: i.path } : {}),
      score: Math.round(i.score * 1000) / 1000,
      lexical: Math.round(i.lexical * 1000) / 1000,
      semantic: Math.round(i.semantic * 1000) / 1000,
      hint: i.hint,
    })),
  };
  const old = pending.get(o.sessionId);
  if (o.stage) {
    // A search or a summary joins the turn's offered set, so opened items are still logged.
    if (old) {
      old.items = merge(old.items, o.offered.items).slice(-24);
      if (!old.turnId && o.turnId) old.turnId = o.turnId;
    } else {
      pending.set(o.sessionId, { at: row.at, turnId: o.turnId, items: o.offered.items, opened: new Set() });
    }
  } else {
    // A summary picked before the message belongs to the same turn; an earlier turn's set is dropped.
    const carry = old && (!old.turnId || !o.turnId || old.turnId === o.turnId);
    const same = old && o.turnId && old.turnId === o.turnId;
    pending.set(o.sessionId, { at: row.at, turnId: o.turnId || old?.turnId || "", items: merge(carry ? old!.items : [], o.offered.items), opened: same ? old!.opened : new Set() });
  }
  append(dir, row);
}

/** Mark an offered thing opened when a tool call or helper plainly touches it. */
export function logOpened(dir: string, sessionId: string, tool: unknown, helper?: string): void {
  const state = pending.get(sessionId);
  if (!state || !state.items.length) return;
  const text = helper ?? JSON.stringify(tool ?? "");
  const name = String((tool as { name?: string } | undefined)?.name ?? (tool as { title?: string } | undefined)?.title ?? "");
  for (const item of state.items) {
    if (state.opened.has(item.id)) continue;
    let how = "";
    if (item.kind === "tool") {
      const server = item.id.slice("tool:".length);
      if (new RegExp("(?:^|[_\\s/])" + server.replace(/[^a-z0-9]+/gi, "[-_ ]?") + "(?:$|[_\\s/])", "i").test(name + " " + text.slice(0, 200))) how = "tool call";
    } else if (helper && item.kind === "role" && item.id === "role:" + helper) {
      how = "helper called";
    } else if (item.path && item.kind !== "run" && item.kind !== "lesson") {
      if (text.includes(item.path)) how = "tool input";
      else {
        const base = path.basename(item.path);
        if (base.includes(".") && base !== "SKILL.md" && text.includes(base)) how = "tool input";
        else if (item.kind === "skill" && new RegExp("/" + item.id.slice(6).replace(/[^a-z0-9-]/gi, "\\$&") + "(?:/|\\b)", "i").test(text)) how = "skill named";
      }
    } else if (item.kind === "run" && item.path && text.includes(item.path)) how = "run opened";
    else if (item.kind === "lesson" && item.title.length > 15 && text.includes(item.title.slice(0, 60))) how = "lesson text";
    if (!how) continue;
    state.opened.add(item.id);
    append(dir, { t: "opened", at: Date.now(), sessionId, turnId: state.turnId, id: item.id, how } satisfies OpenedRow);
  }
}

export function logEnded(dir: string, o: { sessionId: string; turnId: string; word: string; line?: string; stopReason?: string }): void {
  const state = pending.get(o.sessionId);
  if (!state) return;
  if (state.turnId && o.turnId && state.turnId !== o.turnId) return;
  pending.delete(o.sessionId);
  append(dir, {
    t: "ended",
    at: Date.now(),
    sessionId: o.sessionId,
    turnId: o.turnId,
    word: o.word,
    ...(o.line ? { line: oneLine(o.line, 400) } : {}),
    ...(o.stopReason ? { stopReason: o.stopReason } : {}),
  } satisfies EndedRow);
}
