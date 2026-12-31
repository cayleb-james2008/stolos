// Where the model picker stands: over its button when there is room, else under it, and never past the window.
import type { CSSProperties } from "react";

export const MODEL_MENU = "model-menu";

const WIDTH = 340;
const TALLEST = 460;
const EDGE = 8;

export function placePicker(anchor: { top: number; bottom: number; left: number }, view = { width: window.innerWidth, height: window.innerHeight }): CSSProperties {
  const above = anchor.top - EDGE - 6;
  const below = view.height - anchor.bottom - EDGE - 6;
  const up = above >= 320 || above >= below;
  const height = Math.max(0, Math.min(TALLEST, up ? above : below));
  const width = Math.min(WIDTH, view.width - 2 * EDGE);
  return {
    left: Math.max(EDGE, Math.min(anchor.left, view.width - width - EDGE)),
    width,
    // One height while it is open, so typing never makes it jump.
    height,
    top: up ? anchor.top - 6 - height : anchor.bottom + 6,
  };
}
