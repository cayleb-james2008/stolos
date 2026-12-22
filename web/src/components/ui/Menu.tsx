// A button with a popover list, placed by CSS anchor positioning. Arrow keys move between items.
import { useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

export function Menu({ trigger, label, triggerClass, below, id: given, onOpen, children }: {
  trigger: ReactNode;
  label: string;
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
  const close = () => ref.current?.hidePopover();
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>("input, button:not([disabled])")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  };
  return (
    <>
      <button type="button" id={id + "-trigger"} popoverTarget={id} aria-label={label} aria-haspopup="true" className={triggerClass} style={{ anchorName: "--" + id } as CSSProperties}>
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
        onToggle={(e) => {
          const next = e.newState === "open";
          setOpen(next);
          if (next) {
            onOpen?.();
            requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>("input, [aria-pressed=true], button")?.focus());
          }
        }}
      >
        {open ? children(close) : null}
      </div>
    </>
  );
}

export const MENU_ITEM = "row min-h-9 px-2.5 py-1.5 focus-visible:bg-track focus-visible:outline-none";
