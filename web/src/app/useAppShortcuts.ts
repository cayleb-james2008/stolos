// App-wide keyboard shortcuts: the palette, the side's tabs, and Escape from inside the side back to the message box.
import { useEffect } from "react";
import { MODEL_MENU } from "../components/chat/picker-place.ts";
import { toMessageBox } from "../lib/hooks.ts";
import type { SideTab } from "@/lib/types";
import { cycle } from "./shortcuts.ts";
import { useWords } from "./words.ts";

/** What the screen does itself; the keys that need the run list, the pickers or the run. */
export type Move = "new-run" | "run-list" | "previous" | "next" | "stop";
export type ShortcutAction = "palette" | "models" | "leave-side" | "effort" | "mode" | Move | Extract<SideTab, "files" | "terminal" | "preview" | "changes">;

export type KeyLike = {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

export function matchShortcut(e: KeyLike, inSide: boolean): ShortcutAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (e.altKey) return mod || e.shiftKey ? null : key === "arrowup" ? "previous" : key === "arrowdown" ? "next" : null;
  if (!mod) return !e.shiftKey && e.key === "Escape" && inSide ? "leave-side" : null;
  // With Shift the sign on the key is another one, so the key itself is asked.
  if (e.code === "Period" || key === ".") return "mode";
  if (e.shiftKey) {
    return ({ p: "palette", f: "palette", g: "changes", s: "new-run", d: "effort", b: "run-list" } as const)[key as "p"] ?? null;
  }
  if (key === "'" || e.code === "Quote") return "models";
  if (key === "`" || e.code === "Backquote") return "terminal";
  return ({ k: "palette", b: "files", g: "stop" } as const)[key as "k"] ?? null;
}

export function useAppShortcuts({
  onSearch,
  onTab,
  moves,
}: {
  onSearch: () => void;
  onTab: (tab: SideTab) => void;
  moves: { current: Record<Move, () => void> | null };
}) {
  useWords();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = matchShortcut(e, e.target instanceof Element && Boolean(e.target.closest(".beside")));
      if (!action) return;
      if (action === "leave-side") {
        // Leave Escape to an open dialog or menu, and to whatever in the side has already answered it.
        if (e.defaultPrevented || document.querySelector("dialog[open], :popover-open")) return;
        e.preventDefault();
        toMessageBox();
        return;
      }
      e.preventDefault();
      if (action === "models") {
        if (!document.querySelector("dialog[open]")) document.getElementById(MODEL_MENU)?.togglePopover();
      } else if (action === "palette") onSearch();
      else if (action === "files" || action === "terminal" || action === "preview" || action === "changes") onTab(action);
      // A dialog that is open has his attention; nothing behind it changes.
      else if (document.querySelector("dialog[open]")) return;
      else if (action === "effort" || action === "mode") cycle(action);
      else moves.current?.[action]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSearch, onTab, moves]);
}
