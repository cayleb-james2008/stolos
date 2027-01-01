// The chat stays at its newest words. What is on the screen only ever moves up, and it glides there. When something at
// the end goes away, its room stays free until the next words fill it, so nothing he reads or clicks jumps down. Where the
// window or the chat gets another size every row has another height: nothing went away, so no room is kept.
import { useLayoutEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { still } from "@/lib/motion";
import { relax, type Spring } from "@/lib/spring";

const PACE = 18;
/** Pixels a second at the least: the last few would crawl one by one. */
const LEAST = 50;
/** So near to the end counts as being there. */
const NEAR = 40;
/** A run that was just opened, or got another width, finds its heights at once. */
const SETTLING = 400;
/** So long after his click, growth is what he opened. */
const OPENING = 500;
/** A wheel or a touchpad goes on for a moment by itself. So long after he sent something that no longer moves the view. */
const COASTING = 400;

const rest = (): Spring => ({ x: 0, v: 0 });

export type Follow = {
  /** The part that scrolls, the rows in it, what always stays last among them, and the free room under them. */
  view: RefObject<HTMLDivElement | null>;
  body: RefObject<HTMLDivElement | null>;
  foot: RefObject<HTMLDivElement | null>;
  room: RefObject<HTMLDivElement | null>;
  /** He has scrolled up, so far that the way back is worth a button. */
  away: boolean;
  onScroll: () => void;
  onClickCapture: (e: MouseEvent) => void;
  toEnd: () => void;
  /** He looks at something further up from now on. */
  letGo: () => void;
};

export function useFollow(): Follow {
  const view = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  // `at` is where the view stands, `goal` where it is going, `lag` what lies between. A new row pushes the foot down in
  // the same moment, so `held` keeps the foot where it was and lets it go at the same pace: it seems to stand still.
  const s = useRef({ on: true, at: 0, goal: 0, free: 0, high: 0, size: "", lag: rest(), held: rest(), footAt: -1, frame: 0, then: 0, born: 0, opened: null as Element | null, openedAt: -OPENING, folds: null as { whole: HTMLElement; high: number } | null, calledAt: -COASTING, away: false, short: false }).current;

  // The browser moves a view too, to keep in place what is in sight as rows above get their height. While the chat
  // follows, that move would be taken for his hand. While he reads further up, it is what holds his place.
  const follow = (on: boolean) => {
    s.on = on;
    view.current!.style.overflowAnchor = on ? "none" : "auto";
  };
  /** Asked at every frame of a scroll, so the chat is drawn anew only when the answer changes. */
  const tell = (far: boolean) => far !== s.away && setAway((s.away = far));
  /** How far the rows reach below the view. Less than nothing while they do not fill it. */
  const over = () => body.current!.offsetHeight - view.current!.clientHeight;
  /** Where the view stands at the newest words, without the free room. */
  const end = () => Math.max(0, over());

  /** What he opened is longer than the view: he reads it from its first line, and new words do not pull him away. */
  const stay = () => {
    if (s.frame || !s.short) return;
    follow((s.short = false));
    tell(true);
  };

  /** Its button stands under what it folds. It stays under his mouse, but for when its first line would be out of sight. */
  const folded = ({ whole, high }: { whole: HTMLElement; high: number }) => {
    const el = view.current!, first = whole.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 12;
    s.folds = null;
    s.at = s.goal = Math.max(0, Math.min(s.at - high + whole.offsetHeight, first));
    s.lag = rest();
    el.scrollTop = Math.round(s.at);
  };

  const place = () => {
    const el = view.current!;
    const at = Math.round(s.at);
    const free = at && Math.max(0, at - over());
    if (free !== s.free) room.current!.style.height = (s.free = free) + "px";
    // While he scrolls himself only a view that was cut short is put back.
    if (el.scrollTop !== at && (s.on || free)) el.scrollTop = at;
    if (foot.current) foot.current.style.translate = s.held.x ? "0 " + s.held.x.toFixed(1) + "px" : "";
  };

  const step = (now: number) => {
    const seconds = Math.min(0.05, Math.max(0, now - s.then) / 1000);
    s.then = now;
    relax(s.lag, seconds, PACE, LEAST);
    relax(s.held, seconds, PACE, LEAST);
    if (s.lag.x < 0.5) s.lag = rest();
    if (Math.abs(s.held.x) < 0.5) s.held = rest();
    if (s.on) s.at = s.goal - s.lag.x;
    place();
    s.frame = s.lag.x || s.held.x ? requestAnimationFrame(step) : 0;
    stay();
  };
  const start = () => {
    if (s.frame || (!s.lag.x && !s.held.x)) return;
    s.then = performance.now();
    s.frame = requestAnimationFrame(step);
  };

  useLayoutEffect(() => {
    const el = view.current!;
    s.born = performance.now();
    const measure = () => {
      const now = performance.now();
      const last = end();
      const high = el.clientHeight;
      const size = el.offsetWidth + " " + innerWidth + " " + innerHeight;
      if (size !== s.size) [s.size, s.born] = [size, now];
      const settling = now - s.born < SETTLING;
      const atOnce = still() || settling;
      const opening = now - s.openedAt < OPENING;
      const footAt = foot.current?.offsetTop ?? -1;
      if (footAt < 0 || s.footAt < 0 || atOnce || opening) s.held = rest();
      else s.held.x = Math.min(0, s.held.x + s.footAt - footAt);
      s.footAt = footAt;
      // The browser held the row he reads.
      if (!s.on && settling) s.at = s.goal = Math.min(el.scrollTop, last);
      if (s.folds) folded(s.folds);
      // The end is in sight again.
      if (!s.on && last <= s.at + 1) follow(true);
      s.short = false;
      if (s.on && atOnce) {
        s.at = s.goal = last;
        s.lag = rest();
      } else if (s.on) {
        // The message box grew or shrank under his typing: no gliding there.
        if (s.high > high) s.at = Math.min(Math.max(last, s.at), s.at + s.high - high);
        const top = opening && s.opened?.isConnected ? s.opened.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 12 : last;
        s.goal = Math.max(s.at, Math.min(last, top));
        s.lag.x = s.goal - s.at;
        // Only this holds it back. That the end has moved on since it was last measured does not.
        s.short = s.goal < last - NEAR;
      }
      s.high = high;
      place();
      start();
      stay();
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(body.current!);
    watch.observe(el);
    return () => {
      watch.disconnect();
      cancelAnimationFrame(s.frame);
      s.frame = 0;
    };
  }, []);

  const onScroll = () => {
    const el = view.current!;
    const top = el.scrollTop;
    const most = el.scrollHeight - el.clientHeight;
    if (s.at > most + 1 && top >= most - 1) {
      // The rows became fewer and the browser cut the view short.
      place();
    } else if (Math.abs(top - Math.round(s.at)) > 1 && performance.now() - s.calledAt < COASTING) {
      place();
    } else if (Math.abs(top - Math.round(s.at)) > 1) {
      // Not from here, so it was his hand.
      follow(top > s.at && top >= end() - NEAR);
      s.short = false;
      s.at = s.goal = top;
      s.lag = rest();
      place();
    }
    tell(!s.on && end() - top > 240);
  };
  const onClickCapture = (e: MouseEvent) => {
    const line = (e.target as Element).closest("[aria-expanded]"), whole = line?.closest<HTMLElement>("[data-opens]");
    if (line) [s.opened, s.openedAt] = [whole ?? line, performance.now()];
    s.folds = whole && line!.getAttribute("aria-expanded") === "true" ? { whole, high: whole.offsetHeight } : null;
  };
  const toEnd = () => {
    follow(true);
    s.calledAt = performance.now();
    s.short = false;
    s.goal = end();
    // From far away only the last stretch is travelled.
    s.at = still() ? s.goal : Math.max(s.at, s.goal - view.current!.clientHeight);
    s.lag = { x: s.goal - s.at, v: 0 };
    tell(false);
    place();
    start();
  };
  const letGo = () => follow(false);
  return { view, body, foot, room, away, onScroll, onClickCapture, toEnd, letGo };
}