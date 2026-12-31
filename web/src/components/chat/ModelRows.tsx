// One calm line per model: its name, a small note, and a star that keeps it at the top.
import { Check, Star } from "lucide-react";
import type { Group, Row } from "@/lib/model-list";

export function ModelRows({ groups, none, marked, now, favourites, busy, onMark, onPick, onFavourite }: {
  groups: Group[];
  /** What to say when there is nothing to list. */
  none: string;
  marked: string | undefined;
  now: string;
  favourites: string[];
  busy: boolean;
  onMark: (key: string) => void;
  onPick: (row: Row) => void;
  onFavourite: (key: string) => void;
}) {
  let index = 0;
  return (
    <div id="model-rows" role="listbox" aria-label="Models" className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-1">
      {groups.map((g) => (
        <div key={g.title} role="group" aria-label={g.title}>
          <p aria-hidden="true" className="flex justify-between gap-2 px-2.5 pt-2.5 pb-1 text-xs text-ink-3">
            <span className="truncate">{g.title}</span>
            {g.note && <span className="shrink-0">{g.note}</span>}
          </p>
          {g.rows.map((row) => {
            const i = index++;
            const starred = favourites.includes(row.key);
            return (
              <div key={row.key} data-key={row.key} className={"group/row flex scroll-my-8 items-center rounded-control pr-1 " + (row.key === marked ? "bg-track" : "")} onPointerMove={() => onMark(row.key)}>
                <div
                  id={"model-row-" + i}
                  role="option"
                  aria-selected={row.key === marked}
                  aria-current={row.key === now || undefined}
                  aria-disabled={(busy && row.key !== now) || undefined}
                  // The cursor stays in the search box.
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => !(busy && row.key !== now) && onPick(row)}
                  className="flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 py-1 pl-2.5 aria-disabled:cursor-default aria-disabled:opacity-50 pointer-coarse:min-h-11"
                >
                  <span className="min-w-0 flex-1 truncate">{row.name}</span>
                  {row.note && <span className="shrink-0 text-xs text-ink-3">{row.note}</span>}
                  <Check className={"size-4 shrink-0 text-accent " + (row.key === now ? "" : "invisible")} aria-hidden="true" />
                </div>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={(starred ? "Remove " + row.name + " from" : "Add " + row.name + " to") + " favourites"}
                  aria-pressed={starred}
                  title={"Favourite (Ctrl+F)"}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => onFavourite(row.key)}
                  className={"grid size-7 shrink-0 place-items-center rounded-chip text-icon hover:text-ink " + (starred || row.key === marked ? "" : "opacity-0")}
                >
                  <Star className={"size-3.5 " + (starred ? "fill-current" : "")} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      ))}
      {!groups.length && <p className="px-2.5 py-3 text-ink-2">{none}</p>}
    </div>
  );
}
