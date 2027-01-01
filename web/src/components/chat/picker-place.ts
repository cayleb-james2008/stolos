// Where the model picker stands: over the whole message box when there is room, else under it, so his words stay
// in view; and never past the window. It is as tall as what is in it, up to this. And how it goes once he has picked
// with the mouse: it stays, with the cursor in the message box, until his next key.
import { useEffect, type CSSProperties, type MouseEvent, type RefObject } from "react";

/** A click of the mouse or a pen: not a finger, and not a key. */
export const byMouse = (e: MouseEvent): boolean => e.detail > 0 && (e.nativeEvent as PointerEvent).pointerType !== "touch";

/** A key typed outside the open menu closes it, and goes where the cursor is. Escape does only that. */
export function useKeyCloses(menu: RefObject<HTMLElement | null>, open: boolean): void {
  useEffect(() => {
    if (!open) return;
    const away = (e: KeyboardEvent) => {
      // A modifier alone types nothing, and Ctrl+' opens and closes the menu by itself.
      if (menu.current!.contains(e.target as Node) || /^(Shift|Control|Alt|AltGraph|Meta|CapsLock)$/.test(e.key) || (e.ctrlKey && e.key === "'")) return;
      menu.current!.hidePopover();
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", away, true);
    return () => window.removeEventListener("keydown", away, true);
  }, [menu, open]);
}

export const MODEL_MENU = "model-menu";

const WIDTH = 400;
const TALLEST = 460;
const EDGE = 8;
/** Under this much room on both sides (a very long message), it stands over its button instead. */
const LEAST = 220;

type Box = { top: number; bottom: number; left: number };

/** `box` is what must stay clear; `button` is what opened it. */
export function placePicker(box: Box, view = { width: window.innerWidth, height: window.innerHeight }, button: Box = box): CSSProperties {
  const room = (of: Box) => ({ above: of.top - EDGE - 6, below: view.height - of.bottom - EDGE - 6 });
  const clear = room(box);
  const anchor = Math.max(clear.above, clear.below) >= LEAST ? box : button;
  const { above, below } = room(anchor);
  const up = above >= 320 || above >= below;
  const width = Math.min(WIDTH, view.width - 2 * EDGE);
  return {
    left: Math.max(EDGE, Math.min(button.left, view.width - width - EDGE)),
    width,
    maxHeight: Math.max(0, Math.min(TALLEST, up ? above : below)),
    top: up ? "auto" : anchor.bottom + 6,
    bottom: up ? view.height - anchor.top + 6 : "auto",
  };
}
