import { Ellipsis, Folder, Plus, Search, Settings2, Undo2 } from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import type { AppState, ProjectRec, SessionRec } from "@/lib/types";
import * as preset from "@/motion";
import { CrownMark } from "./Marks";

type Props = {
  state: AppState;
  activeSessionId: string | null;
  activeProjectId: string | null;
  onOpenSession: (id: string) => void;
  onManageSession: (id: string) => void;
  onSelectProject: (project: ProjectRec) => void;
  onOpenWorkspaces: () => void;
  onNewRun: () => void;
  onOpenPalette: () => void;
  onOpenRetro: () => void;
  onOpenSettings: () => void;
  disconnected?: boolean;
  compact?: boolean;
};

function dotTone(status: SessionRec["status"]): string {
  switch (status) {
    case "running":
      return "bg-dot-online kairos-signal-dot";
    case "attention":
      return "bg-dot-amber";
    case "error":
      return "bg-unread kairos-signal-dot-pink";
    default:
      return "bg-disabled";
  }
}

export function Sidebar({
  state,
  activeSessionId,
  activeProjectId,
  onOpenSession,
  onManageSession,
  onSelectProject,
  onOpenWorkspaces,
  onNewRun,
  onOpenPalette,
  onOpenRetro,
  onOpenSettings,
  disconnected = false,
  compact = false,
}: Props) {
  const sessions = [...state.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;
  const project = state.projects.find((p) => p.id === (activeSession?.projectId || activeProjectId)) || null;
  const shown = project ? sessions.filter((s) => s.projectId === project.id) : sessions;
  const fxVersion = typeof state.fx.version === "string" ? state.fx.version.trim() : "";
  const portLabel = (typeof window !== "undefined" && window.location.port) || "4780";
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || "");
  const linkTone = !disconnected && state.fx.ready !== false ? "bg-dot-online kairos-signal-dot" : state.fx.ready === false ? "bg-unread kairos-signal-dot-pink" : "bg-dot-amber kairos-signal-dot-amber";

  return (
    <div className="flex h-full min-h-0 flex-col bg-transparent">
      {!compact ? (
        <div className="flex h-13 shrink-0 items-center gap-2 border-b border-hairline px-4">
          <CrownMark size={16} />
          <span className="font-mono text-[13px] font-medium uppercase tracking-[0.18em] text-ink">Fleet</span>
          <span className={"ml-auto size-1.5 rounded-full " + linkTone} aria-hidden="true" />
        </div>
      ) : null}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
        <section>
          <div className="flex items-center justify-between px-1 pb-1">
            <h2 className="kairos-label">Projects</h2>
            <Button variant="ghost" size="icon-xs" onClick={onOpenWorkspaces} aria-label="Add or switch workspace" className="-mr-1 text-ink-3">
              <Plus className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          <ul className="space-y-0.5">
            {state.projects.length === 0 ? (
              <li className="px-1 py-1 text-xs leading-5 text-ink-3">No projects yet</li>
            ) : (
              state.projects.map((p) => {
                const active = p.id === project?.id;
                const projectSessions = state.sessions.filter((s) => s.projectId === p.id);
                const count = projectSessions.length;
                const hasAttention = projectSessions.some((s) => s.status === "attention");
                const hasRunning = projectSessions.some((s) => s.status === "running");
                return (
                  <li key={p.id}>
                    <Button
                      variant="ghost"
                      aria-current={active ? "true" : undefined}
                      onClick={() => onSelectProject(p)}
                      className={cn(
                        "h-8 w-full justify-start gap-2 rounded-md px-2 text-sm font-normal",
                        active ? "bg-track text-ink hover:bg-track" : "text-ink-2 hover:bg-track/60",
                      )}
                    >
                      <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-left">{p.name}</span>
                      {hasAttention ? (
                        <span className="size-1.5 shrink-0 rounded-full bg-dot-amber" title="A run needs approval" aria-hidden="true" />
                      ) : hasRunning ? (
                        <span className="size-1.5 shrink-0 rounded-full bg-dot-online kairos-signal-dot" title="A run is active" aria-hidden="true" />
                      ) : null}
                      <span className="shrink-0 font-mono text-xs text-ink-3">{count}</span>
                    </Button>
                  </li>
                );
              })
            )}
          </ul>
          <Button variant="default" onClick={onNewRun} disabled={!project} className="mt-2 h-8 w-full justify-center gap-1.5 rounded-md text-sm font-medium">
            <Plus className="size-4" aria-hidden="true" />
            New run
          </Button>
        </section>

        <section>
          <div className="flex items-center justify-between px-1 pb-1">
            <h2 className="kairos-label">Sessions</h2>
            <span className="font-mono text-xs text-ink-3">{shown.length}</span>
          </div>
          {shown.length === 0 ? (
            <p className="px-1 py-1 text-xs leading-5 text-ink-3">No sessions yet</p>
          ) : (
            <LayoutGroup id={compact ? "sessions-drawer" : "sessions-sidebar"}>
              <ul className="space-y-0.5">
                {shown.map((s) => {
                  const active = s.id === activeSessionId;
                  return (
                    <li key={s.id} className="relative flex items-center gap-0.5">
                      <Button
                        variant="ghost"
                        aria-label={"Open session " + (s.title || "Untitled run")}
                        aria-current={active ? "true" : undefined}
                        onClick={() => onOpenSession(s.id)}
                        className={cn(
                          "relative h-8 min-w-0 flex-1 justify-start gap-2 rounded-md px-2 text-sm font-normal",
                          active ? "bg-track text-ink hover:bg-track" : "text-ink-2 hover:bg-track/60",
                        )}
                      >
                        {active ? (
                          <motion.span
                            layoutId="run-mark"
                            transition={preset.glide}
                            className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-blue kairos-glow-green"
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className={cn("size-1.5 shrink-0 rounded-full", dotTone(s.status))} aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate text-left">{s.title || "Untitled run"}</span>
                        <span className="shrink-0 font-mono text-xs text-ink-3">{timeAgo(s.updatedAt)}</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={"Manage run " + (s.title || "Untitled run")}
                        aria-haspopup="dialog"
                        onClick={() => onManageSession(s.id)}
                        className="shrink-0 text-ink-3"
                      >
                        <Ellipsis className="size-3.5" aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </LayoutGroup>
          )}
        </section>
      </div>

      <div className="shrink-0 border-t border-hairline p-2">
        <Button variant="ghost" onClick={onOpenPalette} className="h-8 w-full justify-start gap-2 px-2 text-sm font-normal text-ink-2">
          <Search className="size-4 text-icon" aria-hidden="true" />
          Command palette
          <Kbd className="ml-auto">{mac ? "⌘K" : "Ctrl K"}</Kbd>
        </Button>
        <Button variant="ghost" onClick={onOpenRetro} className="h-8 w-full justify-start gap-2 px-2 text-sm font-normal text-ink-2">
          <Undo2 className="size-4 text-icon" aria-hidden="true" />
          Record a lesson
        </Button>
        <Button variant="ghost" onClick={onOpenSettings} className="h-8 w-full justify-start gap-2 px-2 text-sm font-normal text-ink-2">
          <Settings2 className="size-4 text-icon" aria-hidden="true" />
          Settings
        </Button>
      </div>

      <div className="shrink-0 space-y-0.5 border-t border-hairline px-4 py-2.5 text-xs leading-5 text-ink-3">
        <p className="flex items-center gap-1.5 font-mono">
          <span className={"size-1.5 shrink-0 rounded-full " + linkTone} aria-hidden="true" />
          <span>{fxVersion ? "fx " + fxVersion : "fx"} / 127.0.0.1:{portLabel}</span>
        </p>
        {state.fx.ready === false ? (
          <p className="text-destructive-foreground">fx not found — install fx and run fx login codex</p>
        ) : null}
        <p className="kairos-label">Gate {state.core.exists ? "Rattle core" : "TypeScript mirror"}</p>
      </div>
    </div>
  );
}
