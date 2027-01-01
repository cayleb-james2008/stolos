// What becomes of his own messages in the chat: sent, added to running work, held, taken back, taken in.
import { toHelper } from "../../../shared/to-helper.ts";
import type { Item, RunState } from "./run-state.ts";
import type { FleetEvent, PromptImage } from "./types.ts";

export type Handler = (s: RunState, ev: FleetEvent, d: any) => void;

export function push(s: RunState, item: Item): void {
  s.items.push(item);
}

/** Takes a row out; the rows that tools are found in move up. */
export function drop(s: RunState, at: number): void {
  s.items.splice(at, 1);
  for (const [id, row] of Object.entries(s.toolAt)) if (row > at) s.toolAt[id] = row - 1;
}

/** Where his message stands that the server does not have yet, or -1. */
const onItsWay = (s: RunState): number => s.items.findLastIndex((i) => i.kind === "you" && i.sent && !i.steer);
const IMAGE = /^image\/(png|jpeg|webp|gif)$/;
const images = (raw: unknown): PromptImage[] =>
  Array.isArray(raw)
    ? raw.filter((i) => i && typeof i.data === "string" && IMAGE.test(i.mimeType) && /^[A-Za-z0-9+/]+={0,2}$/.test(i.data))
    : [];

function said(s: RunState, ev: FleetEvent, d: any, steered: boolean): void {
  const { text, id: add } = d;
  if (typeof text !== "string") return;
  const pics = images(d.images);
  const files: string[] = Array.isArray(d.files) ? d.files.filter((f: unknown) => typeof f === "string") : [];
  const message = d.message ?? add;
  const more = { at: ev.at, ...(typeof message === "string" ? { message } : {}), ...(pics.length ? { images: pics } : {}), ...(files.length ? { files } : {}) };
  const held = steered && typeof add === "string" ? { add, waits: true } : {};
  // It stands there since he sent it; now the server has it too. A message of his that began work never becomes an addition,
  // also when the server took another one first and calls this one that.
  const at = s.items.findIndex((i) => i.kind === "you" && i.sent && i.text === text);
  const mine = s.items[at];
  if (mine?.kind === "you") {
    const added = steered && mine.steer;
    if (!added) s.aside = null;
    s.items[at] = { kind: "you", id: mine.id, text, ...more, ...(added ? { steer: true, ...held } : {}) };
    return;
  }
  // With one of his on its way, this one began the work: it comes from another window of his.
  const steer = steered || (s.running && s.heard && onItsWay(s) < 0);
  if (!steer) s.plan = [];
  s.heard = true;
  push(s, { kind: "you", id: "u" + ev.seq, text, ...more, ...(steer ? { steer: true, ...held } : {}) });
}

/** "to NAME: words" also stands with that helper. */
function withHelper(s: RunState, text: unknown, add?: unknown): void {
  const to = toHelper(Object.values(s.helpers), String(text));
  if (to) s.helpers[to.helper.id] = { ...to.helper, said: [...(to.helper.said ?? []), { text: to.words, ...(typeof add === "string" ? { add } : {}) }] };
}

/** What he added before Stop went out as his next message: it stands there now, and only there. */
function sentOn(s: RunState, again: unknown): void {
  if (!Array.isArray(again)) return;
  for (let i = s.items.length - 1; i >= 0; i--) {
    const item = s.items[i]!;
    if (item.kind === "you" && item.add && again.includes(item.add)) drop(s, i);
  }
}

export const saidHandlers: Record<string, Handler> = {
  // These two are the screen's own: his message the moment he sends it, and taken back when it could not be sent.
  sent: (s, ev, d) => {
    const pics = images(d.images);
    const mine = { kind: "you" as const, id: "s" + ev.at + "-" + s.items.length, text: d.text, at: ev.at, sent: true, ...(pics.length ? { images: pics } : {}) };
    // What he adds to running work changes nothing else.
    if (d.steer) return push(s, { ...mine, steer: true, waits: true });
    s.aside = { plan: s.plan, heard: s.heard, stopped: s.stopped, running: s.running, turnStartedAt: s.turnStartedAt };
    Object.assign(s, { plan: [], heard: true, running: true, stopped: false, turnStartedAt: ev.at });
    push(s, mine);
  },
  unsent: (s, _ev, d) => {
    const at = s.items.findLastIndex((i) => i.kind === "you" && i.sent && (d.text === undefined || i.text === d.text));
    const mine = s.items[at];
    if (mine?.kind !== "you") return;
    drop(s, at);
    // Unless other work has begun since, all is as it was before he sent it.
    if (!mine.steer) Object.assign(s, s.aside, { aside: null });
  },
  "user.message": (s, ev, d) => {
    sentOn(s, d.again);
    said(s, ev, d, false);
    withHelper(s, d.text);
  },
  "turn.steered": (s, ev, d) => {
    said(s, ev, d, true);
    withHelper(s, d.text, d.id);
  },
  "turn.held": (s, _ev, d) => {
    s.items = s.items.map((i) => (i.kind === "you" && i.waits && i.add === d.id ? { ...i, held: true } : i));
  },
  // He took it back before it left: it was never said.
  "turn.withdrawn": (s, _ev, d) => {
    const at = s.items.findIndex((i) => i.kind === "you" && i.add === d.id);
    if (at >= 0) drop(s, at);
    for (const h of Object.values(s.helpers)) {
      if (h.said?.some((x) => x.add === d.id)) s.helpers[h.id] = { ...h, said: h.said.filter((x) => x.add !== d.id) };
    }
  },
  "turn.taken": (s, ev, d) => {
    if (!Array.isArray(d.ids)) return;
    // It turns to what he added; "Writing" is back with its next words.
    s.writing = false;
    s.items = s.items.map((i) => (i.kind === "you" && i.add && i.waits && d.ids.includes(i.add) ? { ...i, waits: false, takenAt: ev.at } : i));
  },
};
