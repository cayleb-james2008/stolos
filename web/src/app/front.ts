// Says to the server whether this window is in front, so that it knows when to tell him on the desktop instead.
import { api } from "@/lib/api";

/** This window, over the life of the page. */
export const WINDOW = Math.random().toString(36).slice(2, 10);

const tell = () => void api("/api/front", { window: WINDOW, front: document.visibilityState === "visible" && document.hasFocus() }).catch(() => {});
// Read a moment later: a click into a frame of the page blurs the window and keeps it in front.
const soon = () => void setTimeout(tell, 50);

/** Tells it now and on every change. Returns the way to stop. */
export function reportFront(): () => void {
  tell();
  window.addEventListener("focus", soon);
  window.addEventListener("blur", soon);
  document.addEventListener("visibilitychange", soon);
  return () => {
    window.removeEventListener("focus", soon);
    window.removeEventListener("blur", soon);
    document.removeEventListener("visibilitychange", soon);
  };
}
