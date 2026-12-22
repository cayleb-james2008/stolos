// How things move, where CSS cannot do it alone. The timings are read from tokens.css, so there is one set of them.
import { useEffect, useState } from "react";

/** He asked his computer for less movement. */
export const still = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const token = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
/** A time from tokens.css in milliseconds. The build may write 150ms as .15s. */
const time = (name: string): number => parseFloat(token(name)) * (/\dms$/.test(token(name)) ? 1 : 1000);

/** Lets something travel from where it stood to where it now stands, over what it passes. */
export function glide(el: Element, from: { x?: number; y?: number }): void {
  if (still()) return;
  el.animate([{ translate: (from.x ?? 0) + "px " + (from.y ?? 0) + "px", opacity: 1, zIndex: 2 }, { translate: "0 0", opacity: 1, zIndex: 2 }], { duration: time("--travel"), easing: token("--glide") });
}

/** Leaves a picture of something where it stands, to fade while the page has already moved on. */
export function fadeOut(el: Element): void {
  const at = el.getBoundingClientRect();
  if (still() || !at.width) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.ariaHidden = "true";
  Object.assign(ghost.style, { position: "fixed", left: at.left + "px", top: at.top + "px", width: at.width + "px", height: at.height + "px", margin: "0", pointerEvents: "none" });
  document.body.append(ghost);
  void ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: time("--leave"), easing: token("--ease"), fill: "forwards" }).finished.finally(() => ghost.remove());
}

/** Nothing there; there without having moved; come while he watched; on its way out. */
export type How = "" | "still" | "here" | "leaving";

/** How something stands that comes and goes. When the scene around it changes in the same moment, it changes at once too. */
export function usePresence(open: boolean, scene: unknown = null): How {
  const [now, setNow] = useState<{ open: boolean; scene: unknown; how: How }>({ open, scene, how: open ? "still" : "" });
  if (now.open !== open || now.scene !== scene) {
    const cut = now.scene !== scene || still();
    setNow({ open, scene, how: open ? (now.open ? now.how : cut ? "still" : "here") : now.open && !cut ? "leaving" : now.how === "leaving" && !cut ? "leaving" : "" });
  }
  const leaving = now.how === "leaving";
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setNow((s) => (s.how === "leaving" ? { ...s, how: "" } : s)), time("--leave"));
    return () => clearTimeout(timer);
  }, [leaving]);
  return now.how;
}