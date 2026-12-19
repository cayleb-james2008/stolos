import { Search, Settings2 } from "lucide-react";
import { FocusSheet } from "@/chrome/FocusSheet";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import type { AppState } from "@/lib/types";
import { CrownMark } from "./Marks";
import { RunList } from "./RunList";

type Props = {
  state: AppState;
  activeSessionId: string | null;
  activeProjectId: string | null;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
  onOpenSession: (id: string) => void;
  onOpenWorkspaces: () => void;
  onNewRun: () => void;
};

export function TopBar({ state, activeSessionId, activeProjectId, onOpenPalette, onOpenSettings, onOpenSession, onOpenWorkspaces, onNewRun }: Props) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-hairline bg-surface px-3 sm:px-4">
      <CrownMark size={20} />
      <span className="text-ui font-medium leading-6 tracking-[-0.01em] text-ink">Fleet</span>
      <span className="hidden text-xs leading-5 text-ink-3 lg:inline">Agentic workspace</span>

      <div className="ml-auto flex items-center gap-1.5">
        <div className="md:hidden">
          <FocusSheet
            thing="runs-sheet"
            radius={10}
            triggerClassName="inline-flex h-8 items-center gap-1.5 rounded-lg border border-hairline bg-surface px-2.5 text-xs font-medium text-ink outline-none transition-[background-color,transform] duration-(--dur-reveal) hover:bg-board active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-blue focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            trigger={<span>Runs</span>}
            body={(slots) => (
              <div className="flex h-full min-h-0 flex-col">
                <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
                  <slots.Title className="text-title font-medium text-ink">Runs</slots.Title>
                  <slots.Close />
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
                  <RunList
                    compact
                    state={state}
                    activeSessionId={activeSessionId}
                    activeProjectId={activeProjectId}
                    onOpenSession={onOpenSession}
                    onOpenWorkspaces={onOpenWorkspaces}
                    onNewRun={onNewRun}
                  />
                </div>
              </div>
            )}
          />
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={onOpenPalette}
          aria-label="Open the command palette"
          className="gap-1.5 bg-surface text-ink-2"
        >
          <Search className="size-3.5" aria-hidden="true" />
          <span className="hidden text-sm font-normal text-ink-2 sm:inline">Jump to</span>
          <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
        </Button>

        <Button variant="ghost" size="icon-sm" onClick={onOpenSettings} aria-label="Settings">
          <Settings2 className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
