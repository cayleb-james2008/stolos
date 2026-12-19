import { ChevronDown, Folder, Plus } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import type { AppState, SessionRec } from "@/lib/types";
import * as preset from "@/motion";

type Props = {
  state: AppState;
  activeSessionId: string | null;
  activeProjectId: string | null;
  onOpenSession: (id: string) => void;
  onOpenWorkspaces: () => void;
  onNewRun: () => void;
  compact?: boolean;
};

function dotTone(status: SessionRec["status"]): string {
  switch (status) {
    case "running":
      return "bg-dot-green";
    case "attention":
      return "bg-dot-amber";
    case "error":
      return "bg-unread";
    default:
      return "bg-disabled";
  }
}

export function RunList({ state, activeSessionId, activeProjectId, onOpenSession, onOpenWorkspaces, onNewRun, compact = false }: Props) {
  const sessions = [...state.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const project = state.projects.find((p) => p.id === (activeSession?.projectId || activeProjectId)) || null;
  const projectName = project?.name || "No workspace";
  const projectRuns = project ? sessions.filter((s) => s.projectId === project.id) : [];
  const shownRuns = projectRuns.length ? projectRuns : sessions;

  return (
    <div className={cn("flex h-full min-h-0 flex-col gap-4", compact ? "p-1" : "p-3")}>
      <div>
        <h2 className="px-1 pb-1.5 text-xs font-medium text-ink-3">Workspace</h2>
        <Button
          variant="outline"
          onClick={onOpenWorkspaces}
          className="h-9 w-full justify-between gap-2 bg-surface px-2.5 text-sm font-medium text-ink"
          aria-label={"Switch workspace, current " + projectName}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />
            <span className="truncate">{projectName}</span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-icon" aria-hidden="true" />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
          <h2 className="text-xs font-medium text-ink-3">
            Runs <span className="font-mono">{state.sessions.length}</span>
          </h2>
          <Button variant="outline" size="xs" onClick={onNewRun} className="bg-surface text-ink">
            <Plus className="size-3.5" aria-hidden="true" />
            New run
          </Button>
        </div>

        <LayoutGroup id={compact ? "runs-drawer" : "runs-sidebar"}>
          <ul className={cn("min-h-0 flex-1 space-y-0.5", compact ? "" : "overflow-y-auto pr-0.5")}>
            {shownRuns.length === 0 ? (
              <li className="px-1 py-2 text-sm leading-5 text-ink-2">
                No runs yet. Start one with New run; Fleet will open a channel in this workspace.
              </li>
            ) : (
              shownRuns.map((s) => {
                const active = s.id === activeSessionId;
                return (
                  <li key={s.id} className="relative">
                    <Button
                      variant="ghost"
                      aria-current={active ? "true" : undefined}
                      onClick={() => onOpenSession(s.id)}
                      className={cn(
                        "relative h-auto min-h-10 w-full justify-start gap-2 whitespace-normal rounded-lg px-2 py-2 text-left text-sm leading-5 active:scale-[0.99] sm:h-auto",
                        active ? "bg-board text-ink hover:bg-board" : "text-ink-2",
                      )}
                    >
                      {active ? (
                        <motion.span
                          layoutId="run-mark"
                          transition={preset.glide}
                          className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-blue"
                          aria-hidden="true"
                        />
                      ) : null}
                      <span className={cn("size-2 shrink-0 rounded-full", dotTone(s.status))} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-ink">{s.title || "Untitled run"}</span>
                        <span className="mt-0.5 flex items-center gap-2 text-xs text-ink-3">
                          <span>
                            {s.turns} {s.turns === 1 ? "turn" : "turns"}
                          </span>
                          <span className="font-mono">{timeAgo(s.updatedAt)}</span>
                          {s.status === "attention" ? <span className="text-warning-foreground">Needs you</span> : null}
                          {s.status === "error" ? <span className="text-destructive-foreground">Error</span> : null}
                        </span>
                      </span>
                    </Button>
                  </li>
                );
              })
            )}
          </ul>
        </LayoutGroup>
      </div>

      <div className="space-y-1 border-t border-hairline px-1 pt-3 text-xs leading-5 text-ink-3">
        <p>
          Engine <span className="font-mono text-ink-2">fx {state.fx.version || "0.0.21"}</span> on loopback 4780
        </p>
        <p>
          Gate <span className="text-ink-2">{state.core.exists ? "Rattle core" : "TypeScript mirror"}</span>
        </p>
      </div>
    </div>
  );
}
