// A button with a popover list, placed by CSS anchor positioning. Arrow keys move between items.
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { usePresence } from "@/lib/motion";

export function Menu({ trigger, label, title, triggerClass, below, id: given, onOpen, children }: {
  trigger: ReactNode;
  label: string;
  title?: string;
  triggerClass: string;
  below?: boolean;
  id?: string;
  onOpen?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const auto = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = given ?? "menu" + auto;
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const how = usePresence(open);
  const kept = useRef<ReactNode>(null);
  const close = () => ref.current?.hidePopover();
  if (open) kept.current = children(close);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>("input, button:not([disabled])")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  };
  return (
    <>
      <button type="button" id={id + "-trigger"} popoverTarget={id} aria-label={label} title={title} aria-haspopup="true" className={triggerClass} style={{ anchorName: "--" + id } as CSSProperties}>
        {trigger}
      </button>
      <div
        ref={ref}
        id={id}
        popover="auto"
        role="group"
        aria-label={label}
        className="menu"
        data-below={below || undefined}
        style={{ positionAnchor: "--" + id } as CSSProperties}
        onKeyDown={onKeyDown}
        // Filled before it shows, so it opens at its full size and with what is chosen in view.
        onBeforeToggle={(e) => {
          const next = e.newState === "open";
          flushSync(() => setOpen(next));
          if (next) onOpen?.();
        }}
        onToggle={(e) => {
          if (e.newState !== "open") return;
          const menu = ref.current!;
          const chosen = menu.querySelector<HTMLElement>('[aria-pressed="true"]');
          // Only the menu itself scrolls, never the page behind it.
          if (chosen) menu.scrollTop = chosen.offsetTop - (menu.clientHeight - chosen.offsetHeight) / 2;
          menu.querySelector<HTMLElement>("input, [aria-pressed=true], button")?.focus({ preventScroll: true });
        }}
      >
        {how && kept.current}
      </div>
    </>
  );
}

export const MENU_ITEM = "row min-h-9 px-2.5 py-1.5 focus-visible:bg-track focus-visible:outline-none";
