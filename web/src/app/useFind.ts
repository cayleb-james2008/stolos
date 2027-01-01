// Brings a row of the chat he looks for into sight and marks the words in it. Older pages are fetched until it is there.
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Item } from "@/lib/run-state";
import { searchWords } from "../../../shared/search-text.ts";

/** Which row: by its own name here, by what OpenCode calls his message, by the event it came with, or by words in it. */
export type Find = { run: string; id?: string; message?: string; seq?: number; text?: string };

/** So many older pages are fetched for it at most. */
const PAGES = 20;
const MARKED_MS = 6_000;
/** Rows find their height as they come into sight, which moves the one he looks for. So it is looked at again. */
const AGAIN_MS = [0, 60, 200, 450];

const flat = (text: string): string => text.replace(/\s+/g, " ").toLowerCase();

export function rowOf(items: Item[], find: Find): Item | undefined {
  const named = items.find((i) => (find.id !== undefined && i.id === find.id) || (i.kind === "you" && find.message !== undefined && i.message === find.message) || (find.seq !== undefined && i.id === "u" + find.seq));
  if (named || !find.text || find.message || find.id) return named;
  const words = searchWords(find.text), said = (has: (text: string) => boolean) => items.findLast((i) => "text" in i && has(flat(i.text)));
  return said((text) => text.includes(flat(find.text!))) ?? said((text) => words.every((word) => text.includes(word)));
}

/** Where the first of these stands in a row, if it stands there in one piece. */
function placeIn(row: Element, text: string): Range | null {
  const words = new RegExp(text.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "i");
  const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const hit = words.exec((node as Text).data);
    if (!hit) continue;
    const range = document.createRange();
    range.setStart(node, hit.index);
    range.setEnd(node, hit.index + hit[0].length);
    return range;
  }
  return null;
}

/** What he typed, or else each of its words, from the top down. */
function wordsIn(row: Element, text: string): Range[] {
  const whole = placeIn(row, text);
  const found = whole ? [whole] : searchWords(text).flatMap((word) => placeIn(row, word) ?? []);
  return found.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));
}

/** Marked for a while, then as before. */
function mark(row: HTMLElement, words: Range[]): void {
  const all = CSS.highlights;
  if (words.length && all) {
    const now = new Highlight(...words);
    all.set("found", now);
    setTimeout(() => all.get("found") === now && all.delete("found"), MARKED_MS);
  } else {
    // His own words fill only a part of their row.
    const on = row.querySelector<HTMLElement>("[data-mine]") ?? row;
    on.dataset.found = "";
    setTimeout(() => delete on.dataset.found, MARKED_MS);
  }
}

export function useFind(find: Find | null, { items, more, shown, show, load, view, letGo, done }: {
  items: Item[];
  /** There are older pages. */
  more: boolean;
  /** How many of the newest rows are drawn, and the way to draw more. */
  shown: number;
  show: (rows: number) => void;
  load: () => Promise<void>;
  view: RefObject<HTMLDivElement | null>;
  /** The chat no longer follows its newest words. */
  letGo: () => void;
  done: () => void;
}): void {
  const state = useRef({ for: null as Find | null, pages: 0, busy: false }).current;
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!find || state.busy) return;
    if (state.for !== find) Object.assign(state, { for: find, pages: 0 });
    const item = rowOf(items, find);
    if (!item) {
      if (!more || state.pages++ >= PAGES) return done();
      state.busy = true;
      void load().finally(() => {
        state.busy = false;
        setRound((n) => n + 1);
      });
      return;
    }
    const fromEnd = items.length - items.indexOf(item);
    if (fromEnd > shown) return show(fromEnd + 20);
    const row = view.current?.querySelector<HTMLElement>('[data-id="' + CSS.escape(item.id) + '"]');
    if (!row) return done();
    // What he looks for may stand in the part that is folded away.
    if (find.text) row.querySelector<HTMLElement>('[data-more][aria-expanded="false"]')?.click();
    letGo();
    for (const ms of AGAIN_MS) {
      setTimeout(() => {
        const box = view.current;
        if (!box || !row.isConnected) return;
        const words = find.text ? wordsIn(row, find.text) : [];
        const at = words[0]?.getBoundingClientRect(), place = at?.height ? at : row.getBoundingClientRect(), frame = box.getBoundingClientRect();
        // A third from the top: what came before it is in sight, and more of what came after.
        const by = place.top - frame.top - box.clientHeight / 3;
        letGo();
        if (Math.abs(by) > 8) box.scrollTop += by;
        if (ms === AGAIN_MS.at(-1)) mark(row, words);
      }, ms);
    }
    done();
  }, [find, items, shown, more, round]);
}