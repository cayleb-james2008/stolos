// The one button for the side, in the top right corner of the window: the last thing in the chat's header while the
// side is closed, the last thing in the side's own tab row while it is open. Both stand on the same spot.
import type { MouseEvent, ReactNode } from "react";
import { PanelRight } from "lucide-react";
import { Button } from "@/components/ui/Button";

/** Pressed by keyboard, the cursor goes to the button that takes this one's place. */
const follow = (e: MouseEvent) => {
  if (!e.detail) requestAnimationFrame(() => [...document.querySelectorAll<HTMLElement>("[data-side-button]")].find((b) => !b.closest("[inert]"))?.focus());
};

export function SideButton({ open, asks = 0, onClick, children }: {
  open: boolean;
  /** Questions that wait for him while he cannot see them. */
  asks?: number;
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <Button variant="ghost" size="sm" aria-label={open ? "Hide the side panel" : "Show the side panel" + (asks ? ", " + asks + " waiting for you" : "")} aria-expanded={open} data-side-button onClick={(e) => { onClick(); follow(e); }} className="px-2">
      {children}
      <span className="relative">
        <PanelRight className="size-4" aria-hidden="true" />
        {!open && asks > 0 && <span className="absolute -top-1 -right-1 size-2 rounded-[2px] bg-dot-amber ring-2 ring-surface" />}
      </span>
    </Button>
  );
}