// What was said before comes by itself when he scrolls up near the top, or when the screen has room for it. The row he
// looks at stays where it is.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/** So many pixels from the top older messages are fetched. */
const NEAR_TOP = 600;
/** So long rows that were just put above may still find their height. */
const SETTLE = 120;

type Held = { row?: HTMLElement; top: number; end: number };

export function useEarlier(view: RefObject<HTMLDivElement | null>, { more, rows, load }: { more: boolean; rows: number; load: () => Promise<void> }) {
  const busy = useRef(false);
  const held = useRef<Held | null>(null);
  const see = (row?: HTMLElement): Held => ({ row, top: row?.getBoundingClientRect().top ?? 0, end: view.current!.scrollHeight - view.current!.scrollTop });

  useLayoutEffect(() => {
    const el = view.current, h = held.current;
    if (!el || !h) return;
    if (h.row?.isConnected) el.scrollTop += h.row.getBoundingClientRect().top - h.top;
    else el.scrollTop = el.scrollHeight - h.end;
  });

  const earlier = async () => {
    if (busy.current) return;
    busy.current = true;
    const el = view.current!;
    const all = [...el.querySelectorAll<HTMLElement>("[data-row]")];
    // The row he reads. The first one may become a part of an older one.
    const eye = el.getBoundingClientRect().top + el.clientHeight / 3;
    held.current = see(all.slice(1).find((r) => r.getBoundingClientRect().bottom > eye) ?? all[0]);
    try {
      await load();
    } finally {
      window.setTimeout(() => {
        held.current = null;
        busy.current = false;
      }, SETTLE);
    }
  };

  useEffect(() => {
    if (more && view.current!.scrollHeight <= view.current!.clientHeight) void earlier();
  }, [more, rows]);

  const onScroll = () => {
    if (held.current) held.current = see(held.current.row);
    if (more && view.current!.scrollTop < NEAR_TOP) void earlier();
  };
  return { earlier, onScroll };
}