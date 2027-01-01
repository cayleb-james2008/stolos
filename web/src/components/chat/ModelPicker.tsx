// Change the model in three moves: open (click or Ctrl+'), type or arrow, Enter. Thinking is set in the same place.
// A pick with the mouse leaves it open and gives the cursor to the message box; his next key closes it and lands there.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { ChevronDown } from "lucide-react";
import { toBox } from "@/app/words";
import { toMessageBox, useStored } from "@/lib/hooks";
import { modelKey, modelList, remember, stepEffort, type Row } from "@/lib/model-list";
import { effortName } from "@/lib/models";
import { usePresence } from "@/lib/motion";
import type { ConnectionId, ConnectionInfo } from "@/lib/types";
import { ModelRows } from "./ModelRows.tsx";
import { byMouse, MODEL_MENU, placePicker, useKeyCloses } from "./picker-place.ts";

/** So many words that fit no model are not a search: he talks, and the cursor stood here. From four on the menu closes by
 *  itself, three are kept when he closes it. */
const TALKS = 4;
const wordsIn = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

export function ModelPicker({ connections, connection, model, name, effort, efforts, working, triggerClass, onOpen, onPick, onEffort, onConnect }: {
  connections: ConnectionInfo[];
  /** What the run uses now. */
  connection: ConnectionId | null;
  model: string;
  name: string;
  effort: string;
  efforts: string[];
  /** While the agent works, a pick is for his next message. */
  working: boolean;
  triggerClass: string;
  onOpen: () => void;
  onPick: (connection: ConnectionId, model: string, effort?: string) => void;
  onEffort: (effort: string) => void;
  onConnect: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  const [query, setQuery] = useState("");
  /** The row under the arrow keys or the pointer; empty means the first. */
  const [marked, setMarked] = useState("");
  /** He is moving with the arrow keys, so left and right are about thinking and not about the text he typed. */
  const [arrowed, setArrowed] = useState(false);
  const [draft, setDraft] = useState("");
  const [favourites, setFavourites] = useStored<string[]>("stolos.models.favourite", []);
  const [recent, setRecent] = useStored<string[]>("stolos.models.recent", []);
  const how = usePresence(open);

  const groups = useMemo(() => modelList(connections, query, favourites, recent), [connections, query, favourites, recent]);
  const rows = groups.flatMap((g) => g.rows);
  const now = connection ? modelKey(connection, model) : "";
  const at = Math.max(0, rows.findIndex((r) => r.key === marked));
  const current: Row | undefined = rows[at];
  // The levels shown belong to the model in use, or to the one the arrow keys or a search have moved to.
  const other = (arrowed || query !== "") && current && current.key !== now ? current : null;
  const levels = other ? other.efforts : efforts;
  const shown = draft && levels.includes(draft) ? draft : levels.includes(effort) ? effort : "";

  const scrollTo = (key: string, how: ScrollLogicalPosition = "nearest") =>
    requestAnimationFrame(() => menu.current?.querySelector('[data-key="' + CSS.escape(key) + '"]')?.scrollIntoView({ block: how }));

  const close = () => {
    menu.current?.hidePopover();
    toMessageBox();
  };

  const pick = (row: Row, mouse: boolean, thinking = draft || effort) => {
    if (mouse) toMessageBox();
    else close();
    setRecent(remember(recent, row.key));
    onPick(row.connection, row.id, row.efforts.includes(thinking) ? thinking : undefined);
  };

  /** With the mouse the menu stays and his words are for the box again; with the keys he may go on in it. */
  const choose = (level: string, mouse: boolean) => {
    if (other) return pick(other, mouse, level);
    setDraft("");
    onEffort(level);
    if (mouse) toMessageBox();
    else field.current?.focus();
  };
  useKeyCloses(menu, open);

  const search = (text: string) => {
    flushSync(() => {
      setQuery(text);
      setMarked("");
      setArrowed(false);
      setDraft("");
    });
    if (wordsIn(text) >= TALKS && !modelList(connections, text, favourites, recent).some((g) => g.rows.length)) close();
  };

  const favourite = (key: string) => {
    setFavourites(favourites.includes(key) ? favourites.filter((k) => k !== key) : [...favourites, key]);
    scrollTo(key);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    if (e.target !== field.current || e.nativeEvent.isComposing) return;
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && rows.length) {
      e.preventDefault();
      const next = rows[(at + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length]!;
      setMarked(next.key);
      setArrowed(true);
      scrollTo(next.key);
    } else if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && (arrowed || !query) && levels.length) {
      e.preventDefault();
      setDraft(stepEffort(levels, shown, e.key === "ArrowRight" ? 1 : -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (!current) return;
      if (current.key === now) {
        close();
        if (draft && draft !== effort) onEffort(draft);
      } else pick(current, false);
    } else if (e.key.toLowerCase() === "f" && (e.ctrlKey || e.metaKey) && current) {
      e.preventDefault();
      favourite(current.key);
    }
  };

  const where = () => {
    const button = trigger.current!;
    return placePicker((button.closest(".composer") ?? button).getBoundingClientRect(), undefined, button.getBoundingClientRect());
  };
  /** As tall as what is in it, and then it stays so: typing a search never makes it jump. */
  const fit = () => {
    const el = menu.current;
    if (!el?.matches(":popover-open")) return;
    el.style.height = "";
    el.style.height = el.offsetHeight + "px";
  };
  // Services can arrive after it has opened.
  useLayoutEffect(() => {
    if (open && !query) fit();
  }, [connections, favourites, place]);

  useEffect(() => {
    if (!open) return;
    const again = () => setPlace(where());
    window.addEventListener("resize", again);
    return () => window.removeEventListener("resize", again);
  }, [open]);

  // A model without thinking levels has none to show, whatever the run was set to before.
  const level = efforts.length && effort && effort !== "auto" ? effortName(effort) : "";

  return (
    <>
      <button ref={trigger} type="button" id={MODEL_MENU + "-trigger"} popoverTarget={MODEL_MENU} aria-haspopup="dialog" aria-label={"Model: " + (name || "none") + (level ? ", thinking " + level : "")} className={triggerClass}>
        <span className="truncate">{name || "Model"}</span>
        {level && <span className="shrink-0 text-ink-3">{level}</span>}
        <ChevronDown className="size-3.5 shrink-0 text-icon" aria-hidden="true" />
      </button>
      <div
        ref={menu}
        id={MODEL_MENU}
        popover="auto"
        role="dialog"
        aria-label="Choose a model"
        className="menu picker"
        style={place}
        onKeyDown={onKeyDown}
        onBeforeToggle={(e) => {
          const next = e.newState === "open";
          if (!next && wordsIn(query) >= TALKS - 1 && !rows.length) toBox(query);
          flushSync(() => {
            setOpen(next);
            if (!next) return;
            setPlace(where());
            setQuery("");
            setDraft("");
            setArrowed(false);
            setMarked(now);
          });
          if (next) onOpen();
        }}
        onToggle={(e) => {
          if (e.newState !== "open") return;
          fit();
          scrollTo(now);
        }}
      >
        {how !== "" && (
          <>
            <div className="shrink-0 p-2 pb-1">
              <input
                // The attribute itself: the browser then puts the cursor here as the picker shows, before his next key.
                ref={(el) => { field.current = el; el?.setAttribute("autofocus", ""); }}
                className="field"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="Search models"
                aria-label="Search models"
                role="combobox"
                aria-expanded="true"
                aria-controls="model-rows"
                aria-activedescendant={current ? "model-row-" + at : undefined}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <ModelRows groups={groups} none={query ? "No model matches." : "No service is connected yet."} marked={current?.key} now={now} favourites={favourites} onMark={(key) => { setMarked(key); setArrowed(false); }} onPick={(row, mouse) => (row.key !== now ? pick(row, mouse) : mouse ? toMessageBox() : close())} onFavourite={favourite} />
            <div className="shrink-0 space-y-1.5 border-t border-hairline px-3 py-2">
              {working && <p className="text-xs text-ink-2">From your next message.</p>}
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs text-ink-3">{other ? "Thinking for " + other.name : "Thinking"}</p>
                <button type="button" className="shrink-0 rounded-chip px-1 text-xs text-ink-2 hover:text-ink" onClick={() => { menu.current?.hidePopover(); onConnect(); }}>Add a service</button>
              </div>
              <div role="radiogroup" aria-label="Thinking" className="flex min-h-7 gap-1">
                {levels.map((l) => (
                  <button key={l} type="button" role="radio" aria-checked={l === shown} onClick={(e) => choose(l, byMouse(e))} className={"h-7 min-w-0 flex-1 truncate rounded-chip border px-1 text-xs transition-colors duration-(--press) " + (l === shown ? "border-hairline-strong bg-track font-medium text-ink" : "border-transparent text-ink-2 hover:bg-track hover:text-ink")}>
                    {l === "xhigh" ? "X-high" : effortName(l)}
                  </button>
                ))}
                {!levels.length && <p className="self-center text-xs text-ink-2">This model has no thinking levels.</p>}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}
