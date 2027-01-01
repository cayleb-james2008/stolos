// The rows of the palette and of the "/" list: the field above keeps the cursor, arrows move the mark.
import type { KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { marked } from "../../../../shared/search-text.ts";

/** `found`: what he searched for, marked in the label. `under`: a line of its own below it, in place of a note beside it. */
export type Option = { id: string; label: string; note?: string; group?: string; icon?: LucideIcon; found?: string; under?: string };

/** Arrow keys inside the field: the next row to mark, or null when the key is something else. */
export function arrowTo(e: KeyboardEvent, list: string, picked: number, count: number): number | null {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return null;
  e.preventDefault();
  const next = (picked + (e.key === "ArrowDown" ? 1 : count - 1)) % Math.max(1, count);
  document.getElementById(list + "-" + next)?.scrollIntoView({ block: "nearest" });
  return next;
}

export function OptionList<T extends Option>({ id, label, options, picked, onMark, onPick, className }: {
  id: string;
  label: string;
  options: T[];
  picked: number;
  onMark: (index: number) => void;
  onPick: (option: T) => void;
  className?: string;
}) {
  return (
    <ul id={id} role="listbox" aria-label={label} className={cn("overflow-y-auto p-2", className)}>
      {options.map((o, i) => (
        <li key={o.id} role="presentation">
          {o.group && options[i - 1]?.group !== o.group && <p role="presentation" className="px-3 pt-3 pb-1.5 text-xs text-ink-3">{o.group}</p>}
          <div
            id={id + "-" + i}
            role="option"
            aria-selected={i === picked}
            onPointerMove={() => onMark(i)}
            // The cursor stays in the field.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => onPick(o)}
            className={cn("flex min-h-9 cursor-pointer items-center gap-3 rounded-control px-3 pointer-coarse:min-h-11", i === picked && "bg-track")}
          >
            {o.icon && <o.icon className="size-4 shrink-0 text-icon" aria-hidden="true" />}
            {o.under ? (
              <span className="min-w-0 flex-1 py-1.5">
                <span className="line-clamp-2 break-words">{marked(o.label, o.found ?? "").map((piece, n) => (piece.on ? <mark key={n}>{piece.text}</mark> : piece.text))}</span>
                <span className="block truncate text-meta text-ink-3">{o.under}</span>
              </span>
            ) : <span className="min-w-0 flex-1 truncate">{o.label}</span>}
            {o.note && <span className="max-w-[55%] shrink-0 truncate text-meta text-ink-3">{o.note}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}
