// App-wide keyboard shortcuts: palette, workspace drawers, and Escape to close an active drawer.
import { useEffect } from "react";
import { MODEL_MENU } from "../components/chat/picker-place.ts";
import type { DrawerId } from "@/lib/types";
import { cycle } from "./shortcuts.ts";
import { useWords } from "./words.ts";

/** What the screen does itself; the keys that need the run list, the pickers or the run. */
export type Move = "new-run" | "run-list" | "previous" | "next" | "stop";
export type ShortcutAction = "palette" | "models" | "close-drawer" | "effort" | "mode" | Move | DrawerId;

export type KeyLike = {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

export function matchShortcut(e: KeyLike, drawerOpen: boolean): ShortcutAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (e.altKey) return mod || e.shiftKey ? null : key === "arrowup" ? "previous" : key === "arrowdown" ? "next" : null;
  if (!mod) return !e.shiftKey && e.key === "Escape" && drawerOpen ? "close-drawer" : null;
  // With Shift the sign on the key is another one, so the key itself is asked.
  if (e.code === "Period" || key === ".") return "mode";
  if (e.shiftKey) {
    return ({ p: "palette", f: "palette", g: "git", s: "new-run", d: "effort", b: "run-list" } as const)[key as "p"] ?? null;
  }
  if (key === "'" || e.code === "Quote") return "models";
  if (key === "`" || e.code === "Backquote") return "terminal";
  return ({ k: "palette", b: "files", g: "stop" } as const)[key as "k"] ?? null;
}

export function useAppShortcuts({
  onSearch,
  onDrawer,
  onCloseDrawer,
  drawerOpen,
  moves,
}: {
  onSearch: () => void;
  onDrawer: (id: DrawerId) => void;
  onCloseDrawer: () => void;
  drawerOpen: boolean;
  moves: { current: Record<Move, () => void> | null };
}) {
  useWords();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = matchShortcut(e, drawerOpen);
      if (!action) return;
      if (action === "close-drawer") {
        // Leave Escape to open modal dialogs, popover menus, or a list at the message box.
        // A list that has just closed on this very key is already gone from the page.
        if (e.defaultPrevented || document.querySelector("dialog[open], :popover-open, #slash, #at")) return;
        e.preventDefault();
        onCloseDrawer();
        return;
      }
      e.preventDefault();
      if (action === "models") {
        if (!document.querySelector("dialog[open]")) document.getElementById(MODEL_MENU)?.togglePopover();
      } else if (action === "palette") onSearch();
      else if (action === "files" || action === "terminal" || action === "preview" || action === "git") onDrawer(action);
      // A dialog that is open has his attention; nothing behind it changes.
      else if (document.querySelector("dialog[open]")) return;
      else if (action === "effort" || action === "mode") cycle(action);
      else moves.current?.[action]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSearch, onDrawer, onCloseDrawer, drawerOpen, moves]);
}
