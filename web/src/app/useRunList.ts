// The list of runs: the open one comes into view by itself, and the list says when it is moving.
import { useEffect, useLayoutEffect, useRef } from "react";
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
  return {
    ref: box,
    onWheel: touched,
    onTouchMove: touched,
    onPointerEnter: () => void (box.current!.dataset.over = ""),
    onPointerLeave: () => void delete box.current!.dataset.over,
    // Its own edge, not a row in it: the scrollbar.
    onPointerDown: (e: { target: EventTarget; currentTarget: EventTarget }) => e.target === e.currentTarget && touched(),
    onScroll: () => {
      const list = box.current!;
      list.dataset.scrolling = "";
      clearTimeout(still.current);
      still.current = window.setTimeout(() => delete list.dataset.scrolling, 800);
    },
  };
}
