// One handler per event type. Each writes into the draft that applyEvents made; unknown types do nothing.
import type { Item, RunState } from "./run-state.ts";
import type { FleetEvent, Helper, PromptImage, ToolState } from "./types.ts";
import { applyTool } from "./run-tool.ts";
import { rightLine } from "./run-view.ts";
import { applyOldGate, oldPlan } from "./run-old.ts";

type Handler = (s: RunState, ev: FleetEvent, d: any) => void;

export function push(s: RunState, item: Item): void {
  s.items.push(item);
}

function lastIndex(items: Item[], id: string): number {
  for (let i = items.length - 1; i >= 0; i--) if (items[i].id === id) return i;
  return -1;
}

/** Where his message stands that the server does not have yet, or -1. */
const onItsWay = (s: RunState): number => s.items.findLastIndex((i) => i.kind === "you" && i.sent);
const checking = (s: RunState): boolean => s.checks.some((c) => c.state === "running");

const IMAGE = /^image\/(png|jpeg|webp|gif)$/;
const images = (raw: unknown): PromptImage[] =>
  Array.isArray(raw)
    ? raw.filter((i) => i && typeof i.data === "string" && IMAGE.test(i.mimeType) && /^[A-Za-z0-9+/]+={0,2}$/.test(i.data))
    : [];

function said(s: RunState, ev: FleetEvent, text: unknown, raw: unknown, steered: boolean): void {
  if (typeof text !== "string") return;
  const pics = images(raw);
  const at = steered ? -1 : onItsWay(s);
  const mine = s.items[at];
  if (mine?.kind === "you" && mine.text === text) {
    // It stands there since he sent it; now the server has it too.
    s.aside = null;
    s.items[at] = { kind: "you", id: mine.id, text, ...(pics.length ? { images: pics } : {}) };
    return;
  }
  // With one of his on its way, this one began the work: it comes from another window of his.
  const steer = steered || (s.running && s.heard && !mine);
  if (!steer) s.plan = [];
  s.heard = true;
  push(s, { kind: "you", id: "u" + ev.seq, text, ...(pics.length ? { images: pics } : {}), ...(steer ? { steer: true } : {}) });
}

function notice(s: RunState, ev: FleetEvent, text: string, tone: "info" | "warn" | "error"): void {
  // The same line twice in a row (each reopen with a broken engine) says nothing new.
  const last = s.items[s.items.length - 1];
  if (text && !(last?.kind === "notice" && last.text === text)) push(s, { kind: "notice", id: "n" + ev.seq, text, tone });
}

/** One card per turn holds its helpers, in the order they set out. */
function putHelper(s: RunState, h: Helper): void {
  s.helpers[h.id] = h;
  const id = "f" + s.turnId;
  const at = lastIndex(s.items, id);
  const item = s.items[at];
  if (item?.kind !== "fleet") return push(s, { kind: "fleet", id, turnId: s.turnId, helpers: [h] });
  const known = item.helpers.some((x) => x.id === h.id);
  s.items[at] = { ...item, helpers: known ? item.helpers.map((x) => (x.id === h.id ? h : x)) : [...item.helpers, h] };
}

/** The turn is over: nothing may still look busy or waiting. */
function closeTurn(s: RunState, at: number): void {
  s.running = false;
  s.stopping = false;
  for (const [id, ask] of Object.entries(s.asks)) if (!ask.done) delete s.asks[id];
  for (const h of Object.values(s.helpers)) if (h.state === "working") putHelper(s, { ...h, state: "stopped", endedAt: at });
  s.checks = s.checks.map((c) => (c.state === "running" ? { ...c, state: "failed", line: "Did not finish" } : c));
}

const handlers: Record<string, Handler> = {
  // These three are the screen's own: his message the moment he sends it, taken back when it could not be sent, and his Stop.
  sent: (s, ev, d) => {
    s.aside = { plan: s.plan, heard: s.heard, stopped: s.stopped, running: s.running, turnStartedAt: s.turnStartedAt };
    Object.assign(s, { plan: [], heard: true, running: true, stopped: false, turnStartedAt: ev.at });
    const pics = images(d.images);
    push(s, { kind: "you", id: "s" + ev.at, text: d.text, sent: true, ...(pics.length ? { images: pics } : {}) });
  },
  unsent: (s) => {
    const mine = onItsWay(s);
    if (mine < 0) return;
    s.items.splice(mine, 1);
    // Unless other work has begun since, all is as it was before he sent it.
    Object.assign(s, s.aside, { aside: null });
  },
  stopping: (s, _ev, d) => {
    s.stopping = Boolean(d.on) && (s.running || checking(s));
  },
  "user.message": (s, ev, d) => said(s, ev, d.text, d.images, false),
  "turn.steered": (s, ev, d) => said(s, ev, d.text, null, true),

  "turn.started": (s, ev, d) => {
    s.running = true;
    s.stopped = false;
    s.aside = null;
    s.turnId = String(d.turnId || ev.seq);
    s.turnStartedAt = ev.at;
    s.turns += 1;
    const last = s.items[s.items.length - 1];
    s.heard = last?.kind === "you" && !last.steer;
  },
  "turn.ended": (s, ev, d) => {
    closeTurn(s, ev.at);
    if (d.stopReason === "cancelled") s.stopped = true;
    const why = d.error ?? (d.stopReason === "connection_lost" ? "The engine stopped before the request was finished." : "");
    if (!why) return;
    // The result card carries the reason; without a card it is a line of its own.
    const result = s.results[d.turnId];
    const carded = s.items.some((i) => i.kind === "result" && i.turnId === d.turnId);
    if (result && carded) s.results[d.turnId] = { ...result, reason: result.reason ?? String(why) };
    else notice(s, ev, String(why), "error");
  },
  "session.error": (s, ev, d) => {
    closeTurn(s, ev.at);
    notice(s, ev, String(d.message || "Something went wrong in this run."), "error");
  },

  "message.delta": (s, ev, d) => {
    const text = String(d.text ?? "");
    if (d.role !== "agent" || !text) return;
    const last = s.items[s.items.length - 1];
    const anon = !d.messageId && last?.kind === "agent" ? last.id : "";
    const id = anon || "m:" + s.turnId + ":" + (d.messageId || ev.seq);
    const i = lastIndex(s.items, id);
    const item = s.items[i];
    if (item?.kind === "agent") s.items[i] = { ...item, text: item.text + text };
    else push(s, { kind: "agent", id, text });
  },

  "tool.call": (s, ev, d) => applyTool(s, ev, d.tool as ToolState),
  "tool.update": (s, ev, d) => applyTool(s, ev, d.tool as ToolState),
  "tool.pictures": (s, _ev, d) => {
    const names = Array.isArray(d.names) ? d.names.filter((n: unknown) => typeof n === "string") : [];
    const at = s.items.findLastIndex((i) => i.kind === "work" && i.turnId === s.turnId);
    const item = s.items[at];
    if (!names.length || item?.kind !== "work") return;
    s.items[at] = { ...item, pictures: [...(item.pictures ?? []), ...names] };
  },

  memory: (s, _ev, d) => {
    s.memory = {
      project: d.project,
      lessons: d.lessons ?? 0,
      skills: d.skills ?? 0,
      notes: d.notes ?? [],
      ...(Array.isArray(d.hindsight) ? { hindsight: d.hindsight } : {}),
      ...(d.indexStats ? { indexStats: d.indexStats } : {}),
    };
  },

  "memory.recalled": (s, _ev, d) => {
    const prev = s.memory ?? { lessons: 0, skills: 0, notes: [] };
    s.memory = {
      ...prev,
      ...(Array.isArray(d.hindsight) ? { hindsight: d.hindsight } : {}),
      ...(d.indexStats ? { indexStats: d.indexStats } : {}),
    };
  },

  noted: (s, ev, d) => {
    const text = String(d.text ?? "").trim();
    if (!text) return;
    const known = s.noted.some((n) => n.text === text);
    s.noted = known ? s.noted.map((n) => (n.text === text ? { ...n, ...d, text } : n)) : [...s.noted, { ...d, text }];
    if (!known && d.where) notice(s, ev, "Written down in " + d.where + " for next time: " + text, "info");
  },

  // Comes long after the turn it is about, once practice has shown that the rule makes the difference.
  learned: (s, ev, d) => {
    if (d.text && d.right) notice(s, ev, "Learned from your correction: " + d.text + " " + rightLine({ right: d.right, model: typeof d.model === "string" ? d.model : undefined }), "info");
  },

  plan: (s, _ev, d) => {
    s.plan = Array.isArray(d.steps) ? d.steps : oldPlan(d.entries);
  },

  helper: (s, ev, d) => {
    if (!d.id) return;
    const next = d as Helper;
    const known = s.helpers[d.id];
    putHelper(s, { ...known, ...next, startedAt: next.startedAt ?? known?.startedAt ?? ev.at });
  },

  ask: (s, _ev, d) => {
    if (d.id) s.asks[d.id] = { ...d, options: Array.isArray(d.options) ? d.options : [] };
  },
  "ask.done": (s, ev, d) => {
    const ask = s.asks[d.id];
    if (!ask || ask.done) return;
    s.asks[d.id] = { ...ask, done: { choice: d.choice ?? null, text: d.text, by: d.by } };
    push(s, { kind: "answered", id: "a" + ev.seq, askId: d.id });
  },

  check: (s, ev, d) => {
    const i = s.checks.findIndex((c) => c.id === d.id);
    if (i >= 0) s.checks[i] = { ...s.checks[i], ...d };
    else s.checks.push({ at: ev.at, ...d });
    if (!s.running && !checking(s)) s.stopping = false;
  },
  changes: (s, _ev, d) => {
    s.changes[d.turnId] = { ...d, files: Array.isArray(d.files) ? d.files : [] };
  },
  result: (s, ev, d) => {
    const known = s.results[d.turnId];
    s.results[d.turnId] = { at: known?.at ?? ev.at, ...d, undo: d.undo ?? { ready: false } };
    // The card says the refusal itself, so the notice that announced it goes.
    if (d.limit) s.items = s.items.filter((i) => i.kind !== "notice" || i.text !== d.line);
    if (!s.items.some((i) => i.kind === "result" && i.turnId === d.turnId) && (d.word !== "ANSWERED" || d.limit)) push(s, { kind: "result", id: "r" + d.turnId, turnId: d.turnId });
  },

  notice: (s, ev, d) => notice(s, ev, String(d.text || ""), d.tone === "error" || d.tone === "danger" ? "error" : d.tone === "warn" || d.tone === "warning" ? "warn" : "info"),

  config: (s, _ev, d) => {
    if (Array.isArray(d.configOptions)) s.configOptions = d.configOptions;
  },
  "session.created": (s, _ev, d) => {
    if (Array.isArray(d.configOptions) && !s.configOptions.length) s.configOptions = d.configOptions;
    if (d.session && typeof d.session === "object" && d.session.worktree) s.worktree = d.session.worktree;
  },
  "session.updated": (s, _ev, d) => {
    if (d.session && typeof d.session === "object") s.worktree = d.session.worktree ?? null;
  },

  "swarm.post": (s, ev, d) => {
    const text = String(d.text ?? "").trim();
    const agent = String(d.agent ?? "").trim();
    if (!text || !agent) return;
    s.swarmPosts.push({
      seq: typeof d.seq === "number" ? d.seq : ev.seq,
      at: typeof d.at === "number" ? d.at : ev.at,
      agent,
      text,
      ...(typeof d.role === "string" ? { role: d.role } : {}),
      ...(typeof d.model === "string" ? { model: d.model } : {}),
    });
  },
  "worktree.ready": (s, _ev, d) => {
    if (typeof d.path === "string" && typeof d.branch === "string" && typeof d.baseRef === "string") {
      s.worktree = { path: d.path, branch: d.branch, baseRef: d.baseRef, ...(typeof d.dirty === "boolean" ? { dirty: d.dirty } : {}) };
    }
  },
  "intake.spec": (s, _ev, d) => {
    if (typeof d.goal === "string" && typeof d.qualityBar === "string" && typeof d.verification === "string") {
      s.intakeSpec = {
        goal: d.goal,
        qualityBar: d.qualityBar,
        checks: Array.isArray(d.checks) ? d.checks.map(String) : [],
        verification: d.verification,
        ...(typeof d.ossBaseline === "string" ? { ossBaseline: d.ossBaseline } : {}),
      };
    }
  },
  "wrapup.done": (s, ev, d) => {
    s.wrappedUp = true;
    const summary = String(d.summary ?? "").trim();
    if (summary) notice(s, ev, summary, "info");
  },

  gate: applyOldGate,
};

export function applyEvent(s: RunState, ev: FleetEvent): void {
  if (Object.hasOwn(handlers, ev.type)) handlers[ev.type](s, ev, ev.data || {});
}
