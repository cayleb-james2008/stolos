// App-wide keyboard shortcuts: palette, workspace drawers, and Escape to close an active drawer.
import { useEffect } from "react";
import type { DrawerId } from "@/lib/types";

export type ShortcutAction = "palette" | "close-drawer" | DrawerId;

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
  if (e.altKey) return null;
  if (mod && !e.shiftKey && key === "k") return "palette";
  if (mod && e.shiftKey && key === "p") return "palette";
  if (mod && !e.shiftKey && key === "b") return "files";
  if (mod && !e.shiftKey && (key === "`" || e.code === "Backquote")) return "terminal";
  if (mod && e.shiftKey && key === "g") return "git";
  if (!mod && !e.shiftKey && e.key === "Escape" && drawerOpen) return "close-drawer";
  return null;
}

export function useAppShortcuts({
  onSearch,
  onDrawer,
  onCloseDrawer,
  drawerOpen,
}: {
  onSearch: () => void;
  onDrawer: (id: DrawerId) => void;
  onCloseDrawer: () => void;
  drawerOpen: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = matchShortcut(e, drawerOpen);
      if (!action) return;
      if (action === "close-drawer") {
        // Leave Escape to open modal dialogs, popover menus, or the slash command list.
        if (document.querySelector("dialog[open], :popover-open, #slash")) return;
        e.preventDefault();
        onCloseDrawer();
        return;
      }
      e.preventDefault();
      if (action === "palette") onSearch();
      else onDrawer(action);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSearch, onDrawer, onCloseDrawer, drawerOpen]);
}
