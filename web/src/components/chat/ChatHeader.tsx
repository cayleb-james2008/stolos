// The run's title, how it stands while working, quiet workspace drawer toggles, and the way to the fleet.
import { Eye, FolderTree, GitBranch, Layers, Menu as MenuIcon, PanelRight, Terminal } from "lucide-react";
import { RankAvatar } from "@/components/avatar/RankAvatar";
import { Button } from "@/components/ui/Button";
import { Chase, Dot } from "@/components/ui/Mark";
import { Menu, MENU_ITEM } from "@/components/ui/Menu";
import { KEY } from "@/app/shortcuts";
import { useNow } from "@/lib/hooks";
import { helperList, pendingAsks, statusWord } from "@/lib/run-view";
import type { RunState } from "@/lib/run-state";
import { plural, ticking } from "@/lib/tool-text";
import type { DrawerId } from "@/lib/types";
import { cn } from "@/lib/utils";

const DRAWERS: Array<{ id: DrawerId; label: string; icon: typeof FolderTree }> = [
  { id: "files", label: "Files", icon: FolderTree },
  { id: "terminal", label: "Terminal", icon: Terminal },
  { id: "preview", label: "Preview", icon: Eye },
  { id: "git", label: "Git", icon: GitBranch },
];

/** Said only while it matters: a finished run has its result in the chat. */
function Standing({ run, narrow }: { run: RunState; narrow: boolean }) {
  const status = statusWord(run);
  const now = useNow(run.running);
  if (status === "Needs you") return <p className="flex shrink-0 items-center gap-2 text-meta text-warn"><Dot tone="warn" label="Waiting" />Needs you</p>;
  if (status !== "Working") return null;
  return (
    <p className="flex shrink-0 items-center gap-2 text-meta text-ink-2">
      <Chase />
      <span className={narrow ? "sr-only" : undefined}>Working</span>
      <span className="nums text-ink-3">{ticking(now - run.turnStartedAt)}</span>
    </p>
  );
}

export function ChatHeader({
  title,
  project,
  empty,
  hasSession,
  run,
  narrow,
  runsAway,
  panelShown,
  activeDrawer,
  onMenu,
  onDrawer,
  onPanel,
}: {
  title: string;
  project: string;
  /** Nothing asked yet: the question in the middle says all there is to say. */
  empty: boolean;
  hasSession: boolean;
  run: RunState;
  narrow: boolean;
  /** The run list is not beside the chat, so there is a button for it here. */
  runsAway: boolean;
  panelShown: boolean;
  activeDrawer: DrawerId | null;
  onMenu: () => void;
  onDrawer: (id: DrawerId) => void;
  onPanel: () => void;
}) {
  const asks = pendingAsks(run).length;
  const crew = helperList(run).slice(-4);
  return (
    <header className="flex h-13 shrink-0 items-center gap-2 pr-3 pl-3 sm:gap-3 sm:pl-5">
      {runsAway && (
        <Button variant="ghost" size="icon" aria-label="Projects and runs" title={"Run list (" + KEY.runList + ")"} onClick={onMenu}>
          <MenuIcon className="size-4" aria-hidden="true" />
        </Button>
      )}
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <h1 className={empty ? "sr-only" : "min-w-0 truncate text-[15px] font-medium"}>{title}</h1>
        {/* When the columns are wide the project's name gives way long before the title does. */}
        {project && !narrow && !empty && <span className="min-w-0 shrink-[99] truncate text-meta text-ink-3">{project}</span>}
      </div>
      <Standing run={run} narrow={narrow} />
      {hasSession && !narrow && (
        <div role="group" aria-label="Workspace drawers" className="flex shrink-0 items-center gap-0.5">
          {DRAWERS.map(({ id, label, icon: Icon }) => {
            const on = activeDrawer === id;
            return (
              <Button
                key={id}
                variant="ghost"
                size="icon"
                aria-label={label}
                aria-pressed={on}
                title={label + (id in KEY ? " (" + KEY[id as "files"] + ")" : "")}
                onClick={() => onDrawer(id)}
                className={cn(on && "bg-track text-ink")}
              >
                <Icon className="size-4" aria-hidden="true" />
              </Button>
            );
          })}
        </div>
      )}
      {hasSession && narrow && (
        <Menu
          below
          label="Workspace drawers"
          triggerClass={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-control text-ink-2 transition-colors duration-(--press) hover:bg-track hover:text-ink pointer-coarse:size-11",
            activeDrawer && "bg-track text-ink",
          )}
          trigger={<Layers className="size-4" aria-hidden="true" />}
        >
          {(close) => (
            <div className="w-48">
              {DRAWERS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={activeDrawer === id}
                  onClick={() => { close(); onDrawer(id); }}
                  className={MENU_ITEM}
                >
                  <Icon className="size-4 shrink-0 text-icon" aria-hidden="true" />
                  <span className="flex-1 text-left">{label}</span>
                </button>
              ))}
            </div>
          )}
        </Menu>
      )}
      <Button variant="ghost" size="sm" aria-label={panelShown ? "Hide the side panel" : "Show the side panel" + (asks ? ", " + asks + " waiting for you" : "")} aria-expanded={panelShown} onClick={onPanel} className="px-2">
        {crew.length > 0 && !panelShown && !narrow && (
          <span className="flex -space-x-1.5" title={plural(helperList(run).length, "helper")}>
            {crew.map((h) => <RankAvatar key={h.id} name={h.name} role={h.role} />)}
          </span>
        )}
        <span className="relative">
          <PanelRight className="size-4" aria-hidden="true" />
          {!panelShown && asks > 0 && <span className="absolute -top-1 -right-1 size-2 rounded-[2px] bg-dot-amber ring-2 ring-surface" />}
        </span>
      </Button>
    </header>
  );
}
