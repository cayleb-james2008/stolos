// Words come from a model in bursts. They are shown as if written by hand: evenly, a sixth of a second behind.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { written } from "@/lib/flow";
import { Ink } from "@/lib/ink";
import { still } from "@/lib/motion";
import { relax, type Spring } from "@/lib/spring";

const PACE = 12;
/** The reply is over: what is left follows quickly. */
const LAST_PACE = 30;
/** Characters a second at the least, so the last word of a burst does not hang back. */
const LEAST = 80;
/** More than this is never held back, whatever came at once. */
const MOST = 500;
/** Milliseconds between two looks. Words need no more to flow, and every look redraws a paragraph. */
const BEAT = 30;

/** The part of a reply to show now. `live` while it is being written; what was there before stands at once. */
export function useFlow(text: string, live: boolean, root: RefObject<HTMLElement | null>): string {
  const [shown, setShown] = useState(live ? "" : text);
  const s = useRef({ flows: live && !still(), seen: live ? 0 : text.length, behind: { x: 0, v: 0 } as Spring, then: 0, ink: null as Ink | null }).current;

  useEffect(() => {
    if (live && !still()) s.flows = true;
    if (!s.flows) return;
    if (!s.ink && "highlights" in CSS && root.current) {
      s.ink = new Ink();
      s.ink.grew(root.current, -Infinity);
    }
    s.behind.x = Math.min(MOST, s.behind.x + text.length - s.seen);
    // The first word is there the moment it comes.
    if (!s.seen) s.behind.x -= Math.min(s.behind.x, /^\s*\S*\s?/.exec(text)![0].length);
    s.seen = text.length;
    let frame = 0;
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      if (s.then && now - s.then < BEAT) return;
      relax(s.behind, Math.min(0.05, Math.max(0, now - (s.then || now)) / 1000), live ? PACE : LAST_PACE, LEAST);
      s.then = now;
      const there = s.behind.x < 1;
      setShown(there ? text : written(text, text.length - Math.round(s.behind.x)));
      const wet = root.current ? s.ink?.paint(root.current, now) : false;
      if (!there || wet) return;
      s.then = 0;
      cancelAnimationFrame(frame);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [text, live]);

  useLayoutEffect(() => {
    if (s.flows && root.current) s.ink?.grew(root.current, performance.now());
  }, [shown]);
  useEffect(() => () => s.ink?.clear(), []);

  return s.flows ? shown : text;
}