// What Ctrl+K can do besides finding runs.
import { ArrowDown, ArrowUp, Box, Eye, FolderPlus, FolderTree, Gauge, GitBranch, Moon, PanelLeft, PanelRight, Plus, Settings, Shield, Square, Sun, Terminal } from "lucide-react";
import type { Command } from "@/components/Palette";
import type { DrawerId } from "@/lib/types";
import { cycle, KEY } from "./shortcuts.ts";
import type { Theme } from "./useTheme.ts";

const DRAWERS = [
  ["files", FolderTree, "Files"],
  ["terminal", Terminal, "Terminal"],
  ["preview", Eye, "Preview"],
  ["git", GitBranch, "Git"],
] as const;

export function appCommands({ newRun, drawer, addProject, settings, setTheme, panel, runList, move, stop, models }: {
  /** Null before there is a project to start one in. */
  newRun: (() => void) | null;
  /** Null without a run: the drawers belong to one. */
  drawer: { active: DrawerId | null; toggle: (id: DrawerId) => void } | null;
  addProject: () => void;
  settings: () => void;
  setTheme: (theme: Theme) => void;
  panel: { shown: boolean; toggle: () => void };
  runList: { shown: boolean; toggle: () => void };
  /** To the run above or below in the list. */
  move: (step: 1 | -1) => void;
  /** Null when nothing is working. */
  stop: (() => void) | null;
  models: () => void;
}): Command[] {
  const dark = document.documentElement.dataset.theme === "dark";
  // Every key is beside what it does: this list is where he reads them.
  return [
    ...(stop ? [{ id: "stop", icon: Square, label: "Stop", note: "Esc or " + KEY.stop, run: stop }] : []),
    ...(newRun ? [{ id: "new-run", icon: Plus, label: "New run", note: KEY.newRun, run: newRun }] : []),
    { id: "model", icon: Box, label: "Choose model", note: KEY.models, run: models },
    { id: "effort", icon: Gauge, label: "Next thinking level", note: KEY.effort, run: () => cycle("effort") },
    { id: "mode", icon: Shield, label: "Switch between Auto and Ask first", note: KEY.mode, run: () => cycle("mode") },
    { id: "previous", icon: ArrowUp, label: "Previous run", note: KEY.previous, run: () => move(-1) },
    { id: "next", icon: ArrowDown, label: "Next run", note: KEY.next, run: () => move(1) },
    ...(drawer
      ? DRAWERS.map(([id, icon, name]) => ({
          id: "drawer-" + id,
          icon,
          label: (drawer.active === id ? "Close " : "Open ") + name + " drawer",
          note: id === "preview" ? undefined : KEY[id],
          run: () => drawer.toggle(id),
        }))
      : []),
    { id: "run-list", icon: PanelLeft, label: runList.shown ? "Hide the run list" : "Show the run list", note: KEY.runList, run: runList.toggle },
    { id: "panel", icon: PanelRight, label: panel.shown ? "Hide the side panel" : "Show the side panel", run: panel.toggle },
    { id: "add-project", icon: FolderPlus, label: "Add a project", run: addProject },
    { id: "settings", icon: Settings, label: "Settings", run: settings },
    { id: "look", icon: dark ? Sun : Moon, label: dark ? "Switch to light" : "Switch to dark", run: () => setTheme(dark ? "light" : "dark") },
  ];
}
