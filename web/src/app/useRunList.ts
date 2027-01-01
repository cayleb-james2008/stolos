// The list of runs: the open one comes into view by itself, and the list says when he points at it or moves it.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { api, sessionUrl } from "@/lib/api";
import type { SessionRec } from "@/lib/types";

/** Tells the server he has the run in front of him, so that its dot goes. Not while the window is out of sight. */
export function useSeen(run: SessionRec | null): void {
  const id = run?.unseen ? run.id : null;
  useEffect(() => {
    if (!id) return;
    const look = () => void (document.visibilityState === "visible" && api(sessionUrl(id, "seen"), {}).catch(() => {}));
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [id]);
}

/** How far above the lower edge a row has to end to be clear of the fade. */
const CLEAR = 36;

export function useRunList(openId: string | null) {
  const box = useRef<HTMLDivElement>(null);
  const hand = useRef(0);
  const shown = useRef<string | null>(null);
  const still = useRef(0);
  const later = useRef(0);
  /** The mouse is on the list, so no row may change places. */
  const [over, setOver] = useState(false);

  // After every render, because the row may arrive later than the id: loaded, unfolded, or a new run.
  useLayoutEffect(() => {
    if (!openId || shown.current === openId) return;
    const row = box.current?.querySelector<HTMLElement>('[data-id="' + CSS.escape(openId) + '"]');
    if (!row) return;
    shown.current = openId;
    clearTimeout(later.current);
    // Measured a moment later: a group that is just opening has not got its height yet.
    later.current = window.setTimeout(() => {
      const list = box.current;
      // A list he is scrolling by hand is left alone.
      if (!list || Date.now() - hand.current < 1000) return;
      const at = row.getBoundingClientRect(), view = list.getBoundingClientRect();
      const by = at.top < view.top ? at.top - view.top - 8 : at.bottom > view.bottom - CLEAR ? at.bottom - view.bottom + CLEAR : 0;
      if (by) list.scrollBy({ top: by, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }, 220);
  });
  useEffect(() => () => (clearTimeout(still.current), clearTimeout(later.current)), []);

  const touched = () => (hand.current = Date.now());
  /** A run he opened by its own row is where he sees it: the list stays as it is. */
  const onClickCapture = (e: MouseEvent) => {
    const button = (e.target as Element).closest("button");
    const row = button?.closest<HTMLElement>("li[data-id]");
    if (row && row.firstElementChild === button) shown.current = row.dataset.id!;
  };
  const point = (on: boolean) => {
    if (on) box.current!.dataset.over = "";
    else delete box.current!.dataset.over;
    setOver(on);
  };
  const props = {
    ref: box,
    onClickCapture,
    onWheel: touched,
    onTouchMove: touched,
    onPointerEnter: () => point(true),
    onPointerLeave: () => point(false),
    // Its own edge, not a row in it: the scrollbar.
    onPointerDown: (e: { target: EventTarget; currentTarget: EventTarget }) => e.target === e.currentTarget && touched(),
    onScroll: () => {
      const list = box.current!;
      list.dataset.scrolling = "";
      clearTimeout(still.current);
      still.current = window.setTimeout(() => delete list.dataset.scrolling, 800);
    },
  };
  return { props, over };
}
