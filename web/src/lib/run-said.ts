// What becomes of his own messages in the chat: sent, added to running work, held, taken back, taken in.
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

function said(s: RunState, ev: FleetEvent, text: unknown, raw: unknown, steered: boolean, add?: unknown): void {
  if (typeof text !== "string") return;
  const pics = images(raw);
  const held = typeof add === "string" ? { add, waits: true } : {};
  // It stands there since he sent it; now the server has it too. A message of his that began work never becomes an addition.
  const at = s.items.findIndex((i) => i.kind === "you" && i.sent && i.text === text && (!steered || Boolean(i.steer)));
  const mine = s.items[at];
  if (mine?.kind === "you") {
    if (!steered) s.aside = null;
    s.items[at] = { kind: "you", id: mine.id, text, ...(pics.length ? { images: pics } : {}), ...(steered ? { steer: true, ...held } : {}) };
    return;
  }
  // With one of his on its way, this one began the work: it comes from another window of his.
  const steer = steered || (s.running && s.heard && onItsWay(s) < 0);
  if (!steer) s.plan = [];
  s.heard = true;
  push(s, { kind: "you", id: "u" + ev.seq, text, ...(pics.length ? { images: pics } : {}), ...(steer ? { steer: true, ...held } : {}) });
}

const plain = (name: string): string => name.toLowerCase().replace(/[-_\s]+/g, " ").trim();

/** "to NAME: words" also stands with that helper. */
function toHelper(s: RunState, text: unknown, add?: unknown): void {
  const said = /^to ([^:\n]{1,60}):\s*([\s\S]*\S)/i.exec(String(text).trim());
  const helper = said && Object.values(s.helpers).find((h) => plain(h.name) === plain(said[1]!));
  if (helper) s.helpers[helper.id] = { ...helper, said: [...(helper.said ?? []), { text: said![2]!, ...(typeof add === "string" ? { add } : {}) }] };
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
    const mine = { kind: "you" as const, id: "s" + ev.at + "-" + s.items.length, text: d.text, sent: true, ...(pics.length ? { images: pics } : {}) };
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
    said(s, ev, d.text, d.images, false);
    toHelper(s, d.text);
  },
  "turn.steered": (s, ev, d) => {
    said(s, ev, d.text, d.images, true, d.id);
    toHelper(s, d.text, d.id);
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
