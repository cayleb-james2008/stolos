// One handler per event type. Each writes into the draft that applyEvents made; unknown types do nothing.
import type { Item, RunState } from "./run-state.ts";
import { drop, push, saidHandlers, type Handler } from "./run-said.ts";
import type { Ask, FleetEvent, Helper, ToolState } from "./types.ts";
import { applyTool } from "./run-tool.ts";
import { stepKind } from "./tool-text.ts";
import { heldBack, isNo, rightLine, waitedIn } from "./run-view.ts";
import { applyOldGate, oldPlan } from "./run-old.ts";

function lastIndex(items: Item[], id: string): number {
  for (let i = items.length - 1; i >= 0; i--) if (items[i].id === id) return i;
  return -1;
}

const checking = (s: RunState): boolean => s.checks.some((c) => c.state === "running");

function notice(s: RunState, ev: FleetEvent, text: string, tone: "info" | "warn" | "error", about?: string): void {
  // Only the newest line about one thing stands; with no words it just takes the old one away.
  if (about) {
    for (let i = s.items.length - 1; i >= 0; i--) {
      const item = s.items[i]!;
      if (item.kind === "you" && !item.steer) break;
      if (item.kind === "notice" && item.about === about) drop(s, i);
    }
  }
  // The same line twice in a row (each reopen with a broken engine) says nothing new.
  const last = s.items[s.items.length - 1];
  if (text && !(last?.kind === "notice" && last.text === text)) push(s, { kind: "notice", id: "n" + ev.seq, text, tone, ...(about ? { about } : {}) });
}

/** One card per turn holds its helpers, in the order they set out. `turn`: the one that sent it out, when that is known. */
function putHelper(s: RunState, h: Helper, turn = s.turnId): void {
  s.helpers[h.id] = h;
  const id = "f" + turn;
  // One that works on after its answer stays on the card it set out from.
  const old = h.background ? s.items.findLastIndex((i) => i.kind === "fleet" && i.helpers.some((x) => x.id === h.id)) : -1;
  const at = old >= 0 ? old : lastIndex(s.items, id);
  const item = s.items[at];
  if (item?.kind !== "fleet") return push(s, { kind: "fleet", id, turnId: turn, helpers: [h] });
  const known = item.helpers.some((x) => x.id === h.id);
  s.items[at] = { ...item, helpers: known ? item.helpers.map((x) => (x.id === h.id ? h : x)) : [...item.helpers, h] };
}

/** The last words of the answer that just ended get its model and time. */
function answered(s: RunState, at: number, d: any): void {
  for (let i = s.items.length - 1; i >= 0; i--) {
    const item = s.items[i]!;
    if (item.kind === "you" && !item.steer) return;
    if (item.kind !== "agent") continue;
    // Said before this turn: it ended without a word.
    if (item.end) return;
    // From the message these words answer: one he added counts from when the agent took it in, if all of them came after.
    const asked = s.items.slice(0, i).findLast((x) => x.kind === "you" && (!x.steer || x.takenAt));
    const from = (asked?.kind === "you" && asked.takenAt) || s.turnStartedAt;
    s.items[i] = { ...item, end: { ms: from ? at - from - waitedIn(s.waits, from, at) : 0, ...(d.model ? { model: String(d.model), connection: String(d.connection ?? "") } : {}) } };
    return;
  }
}

/** The work stood still for him until now. */
function goesOn(s: RunState, at: number): void {
  s.waits = s.waits.map((w) => (w.to ? w : { ...w, to: at }));
}

/** What this card asks for does not run: he said `no`, or something else first, or it was stopped while it waited. */
function holdBack(s: RunState, ask: Ask, at: number, no: boolean): void {
  if (no) s.noes = [...s.noes, at];
  // A helper's step stands in its own list.
  if (ask.background) return;
  const i = s.items.findLastIndex((x) => x.kind === "work" && x.turnId === s.turnId);
  const item = s.items[i];
  if (item?.kind !== "work") return;
  const open = item.steps.findLastIndex((t) => t.status !== "completed" && t.status !== "failed" && (stepKind(t) === "command") === Boolean(ask.command));
  if (open >= 0) s.items[i] = { ...item, steps: item.steps.map((t, n) => (n === open ? { ...t, refused: no ? "no" : "words" } : t)) };
}

/** The turn is over: nothing may still look busy or waiting. */
function closeTurn(s: RunState, at: number): void {
  goesOn(s, at);
  s.running = false;
  s.writing = false;
  s.stopping = false;
  // What never left stays "Waiting", but there is no longer a queue to take it from.
  s.items = s.items.map((i) => (i.kind === "you" && i.held ? { ...i, held: false } : i));
  for (const [id, ask] of Object.entries(s.asks)) if (!ask.done && !ask.background) delete s.asks[id];
  for (const h of Object.values(s.helpers)) if (h.state === "working" && !h.background) putHelper(s, { ...h, state: "stopped", endedAt: at });
  s.checks = s.checks.map((c) => (c.state === "running" ? { ...c, state: "failed", line: "Did not finish" } : c));
}

const handlers: Record<string, Handler> = {
  ...saidHandlers,
  // The screen's own too: his Stop.
  stopping: (s, _ev, d) => {
    s.stopping = Boolean(d.on) && (s.running || checking(s));
  },
  "turn.started": (s, ev, d) => {
    s.running = true;
    s.stopped = false;
    s.aside = null;
    s.turnId = String(d.turnId || ev.seq);
    s.turnStartedAt = ev.at;
    s.turns += 1;
    const last = s.items[s.items.length - 1];
    s.heard = last?.kind === "you" && !last.steer;
    if (s.heard) s.askedAt = ev.at;
  },
  "turn.ended": (s, ev, d) => {
    closeTurn(s, ev.at);
    answered(s, ev.at, d);
    if (d.stopReason === "cancelled") s.stopped = true;
    s.ends = [{ at: ev.at, outcome: d.stopReason === "cancelled" ? "interrupted" : d.error || ["error", "connection_lost"].includes(d.stopReason) ? "failed" : "succeeded" }, ...s.ends];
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
    // Old runs have the engine's start-up warnings saved as if the agent had said them (server/src/skill-warnings.ts).
    if (text.startsWith("skill discovery warning:")) return;
    const last = s.items[s.items.length - 1];
    const anon = !d.messageId && last?.kind === "agent" ? last.id : "";
    const id = anon || "m:" + s.turnId + ":" + (d.messageId || ev.seq);
    const i = lastIndex(s.items, id);
    const item = s.items[i];
    if (item?.kind === "agent") s.items[i] = { ...item, text: item.text + text };
    else push(s, { kind: "agent", id, text });
    s.writing = true;
  },

  "tool.call": (s, ev, d) => {
    s.writing = false;
    applyTool(s, ev, d.tool as ToolState);
  },
  "tool.update": (s, ev, d) => applyTool(s, ev, d.tool as ToolState),
  "tool.pictures": (s, _ev, d) => {
    const names = Array.isArray(d.names) ? d.names.filter((n: unknown) => typeof n === "string") : [];
    const at = s.items.findLastIndex((i) => i.kind === "work" && i.turnId === s.turnId);
    const item = s.items[at];
    if (!names.length || item?.kind !== "work") return;
    s.items[at] = { ...item, pictures: [...(item.pictures ?? []), ...names] };
  },

  usage: (s, _ev, d) => {
    // An engine that knows only one of the two says nothing he can read, so what stood stays.
    if (d.used > 0 && d.size > 0) s.usage = { used: d.used, size: d.size };
  },

  memory: (s, _ev, d) => {
    s.memory = {
      project: d.project,
      skills: d.skills ?? 0,
      notes: d.notes ?? [],
      ...(d.indexStats ? { indexStats: d.indexStats } : {}),
    };
  },

  "memory.recalled": (s, _ev, d) => {
    const prev = s.memory ?? { skills: 0, notes: [] };
    s.memory = {
      ...prev,
      ...(d.indexStats ? { indexStats: d.indexStats } : {}),
    };
  },

  noted: (s, ev, d) => {
    const text = String(d.text ?? "").trim();
    if (!text) return;
    // Old logs say a line twice: the second time when he had it kept for every agent.
    if (s.noted.some((n) => n.text === text)) return;
    s.noted = [...s.noted, { text, where: d.where }];
    if (d.where) notice(s, ev, "Written down in " + d.where + " for next time: " + text, "info");
  },

  // Comes long after the turn it is about, once practice has shown that the rule makes the difference.
  learned: (s, ev, d) => {
    if (d.text && d.right) notice(s, ev, "Learned from your correction: " + d.text + " " + rightLine({ right: d.right, model: typeof d.model === "string" ? d.model : undefined }), "info");
  },

  plan: (s, _ev, d) => {
    s.plan = Array.isArray(d.steps) ? d.steps : oldPlan(d.entries);
    s.asked = Boolean(d.asked);
  },

  helper: (s, ev, d) => {
    if (!d.id) return;
    const { turnId, ...next } = d as Helper & { turnId?: string };
    const known = s.helpers[d.id];
    putHelper(s, { ...known, ...next, startedAt: next.startedAt ?? known?.startedAt ?? ev.at }, turnId);
  },

  "last.check": (s, ev, d) => {
    s.lastCheck = { command: String(d.command ?? ""), verdict: d.verdict, detail: String(d.detail ?? "") };
    // Of one message the last one counts.
    if (d.verdict === "passed" || d.verdict === "failed") s.tested = [...s.tested.filter((c) => c.at !== ev.at), { ...s.lastCheck, at: ev.at }];
  },

  ask: (s, ev, d) => {
    if (!d.id) return;
    s.asks[d.id] = { ...d, at: ev.at, options: Array.isArray(d.options) ? d.options : [] };
    // What a helper asks holds up that helper only.
    if (!d.background && s.running && s.waits.every((w) => w.to)) s.waits = [...s.waits, { from: ev.at }];
  },
  "ask.done": (s, ev, d) => {
    const ask = s.asks[d.id];
    if (!ask || ask.done) return;
    s.asks[d.id] = { ...ask, done: { choice: d.choice ?? null, text: d.text, by: d.by } };
    if (!Object.values(s.asks).some((a) => !a.done && !a.background)) goesOn(s, ev.at);
    const unanswered = ask.kind !== "question" && d.by !== "you" && !d.choice;
    if (unanswered || heldBack(s.asks[d.id])) holdBack(s, ask, ev.at, isNo(s.asks[d.id]));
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
    // Said already, by the line when it began or by an earlier card: this card does not repeat it.
    const shared: string[] = Array.isArray(d.shared) ? d.shared : [];
    const sharedSaid = known?.sharedSaid ?? (shared.length > 0 && shared.every((title) => s.beside.includes(title)));
    if (shared.length) s.beside = shared;
    s.results[d.turnId] = { at: known?.at ?? ev.at, ...d, undo: d.undo ?? { ready: false }, ...(shared.length ? { sharedSaid } : {}) };
    // The card says the refusal itself, so the notice that announced it goes.
    if (d.limit) s.items = s.items.filter((i) => i.kind !== "notice" || i.text !== d.line);
    if (!s.items.some((i) => i.kind === "result" && i.turnId === d.turnId) && (d.word !== "ANSWERED" || d.limit)) push(s, { kind: "result", id: "r" + d.turnId, turnId: d.turnId });
  },

  notice: (s, ev, d) => {
    if (Array.isArray(d.beside)) s.beside = d.beside;
    notice(s, ev, String(d.text || ""), d.tone === "error" || d.tone === "danger" ? "error" : d.tone === "warn" || d.tone === "warning" ? "warn" : "info", typeof d.about === "string" ? d.about : undefined);
  },

  config: (s, _ev, d) => {
    if (Array.isArray(d.configOptions)) s.configOptions = d.configOptions;
  },
  "session.created": (s, _ev, d) => {
    if (Array.isArray(d.configOptions) && !s.configOptions.length) s.configOptions = d.configOptions;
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
