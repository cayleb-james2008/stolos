// The message box stands in the middle of an empty run and at the foot of a started one. It glides between the two.
import { useLayoutEffect, useRef, type RefObject } from "react";

export function useGlide<T extends HTMLElement>(centred: boolean, run: string | null): RefObject<T | null> {
  const ref = useRef<T>(null);
  const was = useRef({ centred, run, top: 0 });
  useLayoutEffect(() => {
    const from = was.current;
    // Its place is only worth reading while it can still be left.
    if (!ref.current || (!centred && !from.centred)) return void (was.current = { ...from, centred, run });
    const top = ref.current.getBoundingClientRect().top;
    was.current = { centred, run, top };
    if (from.run !== run || !from.centred || centred || !from.top) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    ref.current.animate([{ transform: "translateY(" + (from.top - top) + "px)" }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
  });
  return ref;
}