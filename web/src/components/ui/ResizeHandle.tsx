// The one drag handle. It sizes the column it stands in, remembers that size, and a double click puts it back.
// The size is written straight onto the column, so dragging does not redraw the screen on every move.
import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";

export type Sizing = {
  /** What the size is remembered under; the column reads it as `--size-<name>`. */
  name: string;
  label: string;
  min: number;
  max: number;
};

const store = (name: string) => "stolos.size." + name;

function saved(name: string): number | null {
  const n = Number(localStorage.getItem(store(name)));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** How wide the run list may be pulled: the chat gives way down to 640 px, then the side down to 360 px.
 *  (The side's edge needs no such limit: the side itself gives way once the chat is at its least.) */
function most(name: string, now: number, max: number): number {
  if (name !== "left") return max;
  const spare = (selector: string, least: number) => Math.max(0, (document.querySelector(selector)?.getBoundingClientRect().width ?? least) - least);
  return Math.min(max, now + spare("main", 640) + spare(".beside", 360));
}

/** `edge` is the side of the column the handle is on. Left and right size its width, bottom its height. */
export function ResizeHandle({ name, label, min, max, edge }: Sizing & { edge: "left" | "right" | "bottom" }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; size: number; max: number } | null>(null);
  const down = edge === "bottom";
  const sign = edge === "left" ? -1 : 1;
  const variable = "--size-" + name;

  const column = () => ref.current!.parentElement!;
  const now = () => column().getBoundingClientRect()[down ? "height" : "width"];
  const show = () => ref.current!.setAttribute("aria-valuenow", String(Math.round(now())));
  const set = (px: number, limit = max) => {
    column().style.setProperty(variable, Math.round(Math.max(min, Math.min(limit, px))) + "px");
    show();
  };
  // What the window leaves room for is kept, not what was asked for, so the next move starts from what he sees.
  const keep = () => {
    const px = Math.round(now());
    localStorage.setItem(store(name), String(px));
    set(px);
  };
  const reset = () => {
    localStorage.removeItem(store(name));
    column().style.removeProperty(variable);
    show();
  };

  useLayoutEffect(() => {
    const px = saved(name);
    if (px === null) show();
    else set(px);
    // A column closed by key in the middle of a drag must not leave the drag's cursor behind.
    return () => {
      if (drag.current) delete document.documentElement.dataset.resizing;
    };
  }, [name]);

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    // No text is selected on the way, and the cursor keeps its shape wherever it goes.
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { from: down ? e.clientY : e.clientX, size: now(), max: most(name, now(), max) };
    document.documentElement.dataset.resizing = down ? "height" : "width";
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const moved = (down ? e.clientY : e.clientX) - d.from;
    if (moved) set(d.size + sign * moved, d.max);
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    delete document.documentElement.dataset.resizing;
    // A press that moved nothing keeps the default.
    if (Math.round(now()) !== Math.round(d.size)) keep();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16;
    const grow = down ? "ArrowDown" : edge === "left" ? "ArrowLeft" : "ArrowRight";
    const shrink = down ? "ArrowUp" : edge === "left" ? "ArrowRight" : "ArrowLeft";
    if (e.key === "Enter") reset();
    else {
      const px = e.key === grow ? now() + step : e.key === shrink ? now() - step : e.key === "Home" ? min : e.key === "End" ? max : null;
      if (px === null) return;
      set(px, most(name, now(), max));
      keep();
    }
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={ref}
      className="resize"
      data-edge={edge}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={down ? "horizontal" : "vertical"}
      aria-valuemin={min}
      aria-valuemax={max}
      // In a dialog the column has no size yet when the handle arrives.
      onFocus={show}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onLostPointerCapture={end}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
    />
  );
}
