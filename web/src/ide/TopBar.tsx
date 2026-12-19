import { Search, Settings2 } from "lucide-react";
import { FocusSheet } from "@/chrome/FocusSheet";
import { Button } from "@/components/ui/button";
import type { AppState, ProjectRec } from "@/lib/types";
import { CrownMark } from "./Marks";
import { Sidebar } from "./Sidebar";

type Props = {
  state: AppState;
  activeSessionId: string | null;
  activeProjectId: string | null;
  disconnected?: boolean;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
  onOpenSession: (id: string) => void;
  onManageSession: (id: string) => void;
  onSelectProject: (project: ProjectRec) => void;
  onOpenWorkspaces: () => void;
  onNewRun: () => void;
  onOpenRetro: () => void;
};

export function TopBar({
  state,
  activeSessionId,
  activeProjectId,
  disconnected = false,
  onOpenPalette,
  onOpenSettings,
  onOpenSession,
  onManageSession,
  onSelectProject,
  onOpenWorkspaces,
  onNewRun,
  onOpenRetro,
}: Props) {
  const linkTone = !disconnected && state.fx.ready !== false ? "bg-dot-online kairos-signal-dot" : state.fx.ready === false ? "bg-unread kairos-signal-dot-pink" : "bg-dot-amber kairos-signal-dot-amber";
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline bg-transparent px-3 md:hidden">
      <CrownMark size={16} />
      <span className="font-mono text-[13px] font-medium uppercase tracking-[0.18em] text-ink">Fleet</span>
      <span className={"size-1.5 rounded-full " + linkTone} aria-hidden="true" />
      <div className="ml-auto flex items-center gap-1.5">
        <FocusSheet
          thing="runs-sheet"
          radius={12}
          triggerClassName="inline-flex h-8 items-center rounded-full border border-hairline bg-surface px-3 font-mono text-xs font-medium uppercase tracking-[0.1em] text-ink outline-none transition-colors duration-(--dur-reveal) hover:border-ink-3 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
          trigger={<span>Sessions</span>}
          body={(slots) => (
            <div className="flex h-full min-h-0 flex-col">
              <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
                <slots.Title className="text-title font-semibold text-ink">Sessions</slots.Title>
                <slots.Close />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                <Sidebar
                  compact
                  state={state}
                  disconnected={disconnected}
                  activeSessionId={activeSessionId}
                  activeProjectId={activeProjectId}
                  onOpenSession={(id) => {
                    slots.dismiss?.();
                    onOpenSession(id);
                  }}
                  onManageSession={(id) => {
                    slots.dismiss?.();
                    onManageSession(id);
                  }}
                  onSelectProject={(project) => {
                    slots.dismiss?.();
                    onSelectProject(project);
                  }}
                  onOpenWorkspaces={() => {
                    slots.dismiss?.();
                    onOpenWorkspaces();
                  }}
                  onNewRun={() => {
                    slots.dismiss?.();
                    onNewRun();
                  }}
                  onOpenPalette={() => {
                    slots.dismiss?.();
                    onOpenPalette();
                  }}
                  onOpenRetro={() => {
                    slots.dismiss?.();
                    onOpenRetro();
                  }}
                  onOpenSettings={() => {
                    slots.dismiss?.();
                    onOpenSettings();
                  }}
                />
              </div>
            </div>
          )}
        />
        <Button variant="ghost" size="icon-sm" onClick={onOpenPalette} aria-label="Open the command palette">
          <Search className="size-4" aria-hidden="true" />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onOpenSettings} aria-label="Settings">
          <Settings2 className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
