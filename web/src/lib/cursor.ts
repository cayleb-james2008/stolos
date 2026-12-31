import { useEffect, type RefObject } from "react";

/** Something opened with a field of its own: the cursor goes into it, also inside a sheet that opens around it. */
export function useCursorHere(field: RefObject<HTMLElement | null>) {
  useEffect(() => {
    // The sheet looks for this when it opens; React's own autoFocus does not set it.
    field.current?.setAttribute("autofocus", "");
    const frame = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
}