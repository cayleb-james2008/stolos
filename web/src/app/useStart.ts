// The message box stands in the middle of an empty run and at the foot of a started one. With his first words the two
// part from one place: the words go up into the chat, the box goes down, and the question that stood there fades.
import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { fadeOut, glide } from "@/lib/motion";

type Place = { x: number; y: number };
const placeOf = (el: Element | null | undefined): Place | null => {
  const at = el?.getBoundingClientRect();
  return at ? { x: at.left, y: at.top } : null;
};
const move = (el: Element | null | undefined, from: Place | null) => {
  const to = placeOf(el);
  if (from && to) glide(el!, { x: from.x - to.x, y: from.y - to.y });
};

/** `leaving` is called with his first words still in the box; what follows on the screen starts from there. */
export function useStart(): { dock: RefObject<HTMLDivElement | null>; leaving: () => void } {
  const dock = useRef<HTMLDivElement>(null);
  const from = useRef<{ box: Place | null; words: Place | null } | null>(null);
  const leaving = useCallback(() => {
    const around = document.querySelectorAll("[data-start]");
    if (!around.length) return;
    from.current = { box: placeOf(dock.current), words: placeOf(dock.current?.querySelector("textarea")) };
    around.forEach(fadeOut);
  }, []);
  useLayoutEffect(() => {
    const was = from.current;
    if (!was) return;
    from.current = null;
    move(dock.current, was.box);
    const row = document.querySelector('[data-row="you"]');
    const words = placeOf(row?.querySelector("[data-mine]"));
    if (!row || !was.words || !words) return;
    glide(row, { x: was.words.x - words.x, y: was.words.y - words.y });
    // They lie on the box they leave, not behind it.
    glide(row.closest("[data-chat]")!, {});
  });
  return { dock, leaving };
}