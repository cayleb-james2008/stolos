// A native modal <dialog>: the browser traps focus, closes on Escape and gives focus back.
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { X } from "lucide-react";
import { usePresence } from "@/lib/motion";
import { Button } from "./Button.tsx";
import { ResizeHandle, type Sizing } from "./ResizeHandle.tsx";

export function Dialog({ open, onClose, label, side = "center", width, resize, instant, plain, children }: {
  open: boolean;
  onClose: () => void;
  label: string;
  side?: "center" | "left" | "right";
  width?: number;
  /** He can drag its inner edge, or its right one when it stands in the middle. */
  resize?: Sizing;
  /** Opened by a key many times a day: it is there and gone at once. */
  instant?: boolean;
  /** It opens with the keyboard on itself, not on a field, and words he talks at it go to the message box behind. (Settings.) */
  plain?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const how = usePresence(open);
  // On its way out it keeps the look it had, whatever its owner has already cleared.
  const kept = useRef<ReactNode>(null);
  if (open) kept.current = children;
  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) {
      d.showModal();
      if (plain) d.focus();
    }
    // Closed by the dialog itself, never just removed: that is what gives focus back.
    if (!open && d?.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      data-side={side}
      data-resize={resize ? "" : undefined}
      data-instant={instant || undefined}
      data-plain={plain || undefined}
      tabIndex={plain ? -1 : undefined}
      aria-label={label}
      style={{ ...(width ? { "--dialog-width": width + "px" } : {}), ...(resize ? { "--dialog-size": "var(--size-" + resize.name + ")" } : {}) } as CSSProperties}
      // The browser reports a close a moment later. Opened again by then (Escape, Ctrl+K), it has to stay open:
      // so Escape goes through our own state first, and a late report counts only when it really is closed.
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onClose={() => open && !ref.current?.open && onClose()}
      {...{ closedby: "any" }}
    >
      {how && kept.current}
      {how && resize && <ResizeHandle {...resize} edge={side === "right" ? "left" : "right"} />}
    </dialog>
  );
}

export function DialogHead({ title, onClose, children }: { title: string; onClose: () => void; children?: ReactNode }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 pr-3 pl-5">
      <h2 className="min-w-0 flex-1 truncate text-[15px] font-medium">{title}</h2>
      {children}
      <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
        <X className="size-4" aria-hidden="true" />
      </Button>
    </header>
  );
}