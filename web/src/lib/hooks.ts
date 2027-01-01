import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from "react";

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", notify);
      return () => m.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
  );
}

/** The time now, moving on only while something is being timed: every second, or as seldom as it is read. */
export function useNow(active: boolean, every = 1000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [active, every]);
  return now;
}

/** When the button he pressed goes away, the one that takes its place (`data-next`), or else the first, has the keyboard. */
export function useFocusKept(part: RefObject<HTMLElement | null>): void {
  const had = Boolean(part.current?.contains(document.activeElement));
  useLayoutEffect(() => {
    const el = part.current;
    if (had && el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>("[data-next]") ?? el.querySelector("button"))?.focus({ preventScroll: true });
  });
}

/** Puts the cursor at the end of the message box; on a phone only into the chat, where no keyboard comes up. */
export function toMessageBox(): void {
  const box = window.matchMedia("(pointer: fine)").matches ? "textarea[aria-label=Message]" : "[aria-label=Conversation]";
  const at = document.querySelector<HTMLElement>(box);
  at?.focus({ preventScroll: true });
  if (at instanceof HTMLTextAreaElement) at.setSelectionRange(at.value.length, at.value.length);
}

/** A value kept in this browser across reloads. */
export function useStored<T>(key: string, fallback: T): [T, (next: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  });
  // The same function for as long as the key is: what is handed this one is not made again with every render.
  const set = useCallback((next: T) => {
    setValue(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* private window: keep it for this page only */
    }
  }, [key]);
  return [value, set];
}
