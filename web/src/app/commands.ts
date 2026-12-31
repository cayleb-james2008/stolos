// What Ctrl+K can do besides finding runs.
import { Eye, FolderPlus, FolderTree, GitBranch, Moon, PanelRight, Plus, Settings, Sun, Terminal } from "lucide-react";
import type { Command } from "@/components/Palette";
import type { DrawerId } from "@/lib/types";
import type { Theme } from "./useTheme.ts";

const DRAWERS = [
  ["files", FolderTree, "Files"],
  ["terminal", Terminal, "Terminal"],
  ["preview", Eye, "Preview"],
  ["git", GitBranch, "Git"],
] as const;

export function appCommands({ newRun, drawer, addProject, settings, setTheme, panel }: {
  /** Null before there is a project to start one in. */
  newRun: (() => void) | null;
  /** Null without a run: the drawers belong to one. */
  drawer: { active: DrawerId | null; toggle: (id: DrawerId) => void } | null;
  addProject: () => void;
  settings: () => void;
  setTheme: (theme: Theme) => void;
  panel: { shown: boolean; toggle: () => void };
}): Command[] {
  const dark = document.documentElement.dataset.theme === "dark";
  return [
    ...(newRun ? [{ id: "new-run", icon: Plus, label: "New run", run: newRun }] : []),
    ...(drawer
      ? DRAWERS.map(([id, icon, name]) => ({
          id: "drawer-" + id,
          icon,
          label: (drawer.active === id ? "Close " : "Open ") + name + " drawer",
          run: () => drawer.toggle(id),
        }))
      : []),
    { id: "add-project", icon: FolderPlus, label: "Add a project", run: addProject },
    { id: "settings", icon: Settings, label: "Settings", run: settings },
    { id: "look", icon: dark ? Sun : Moon, label: dark ? "Switch to light" : "Switch to dark", run: () => setTheme(dark ? "light" : "dark") },
    { id: "panel", icon: PanelRight, label: panel.shown ? "Hide the side panel" : "Show the side panel", run: panel.toggle },
  ];
}
