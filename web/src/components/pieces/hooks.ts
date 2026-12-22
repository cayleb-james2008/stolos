import { useEffect, useRef, useState, type KeyboardEvent } from "react";

/** The width of an element, kept current. 0 until it is measured. */
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seen = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Many marks, one tab stop: arrows move between them, and the one pointed at or focused is "active". */
export function useMarks(count: number) {
  const [active, setActive] = useState<number | null>(null);
  const [cursor, setCursor] = useState(0);
  const stop = Math.min(cursor, count - 1);
  const mark = (i: number) => ({
    type: "button" as const,
    tabIndex: i === stop ? 0 : -1,
    onPointerEnter: () => setActive(i),
    onPointerLeave: () => setActive(null),
    onFocus: () => {
      setCursor(i);
      setActive(i);
    },
    onBlur: () => setActive(null),
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === "Escape") return setActive(null);
      const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? i + 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? count - 1 : null;
      if (next === null) return;
      e.preventDefault();
      const all = e.currentTarget.closest("[data-marks]")?.querySelectorAll<HTMLButtonElement>("[data-mark]");
      all?.[Math.max(0, Math.min(count - 1, next))]?.focus();
    },
    "data-mark": true,
  });
  return { active: active === null || active >= count ? null : active, mark };
}
