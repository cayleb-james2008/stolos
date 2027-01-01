// The one side beside the chat: who works on what, what changed, the project's files, a page, a shell, and what
// Stolos knows. Cards stand on the grey page; Files, Preview and Terminal fill it as one sheet like the chat's.
import { pendingAsks, workingHelpers } from "@/lib/run-view";
import type { RunState } from "@/lib/run-state";
import type { SideTab } from "@/lib/types";
import { cn } from "@/lib/utils";
import { FileDrawer } from "@/components/drawers/FileDrawer";
import { PreviewDrawer } from "@/components/drawers/PreviewDrawer";
import { TerminalDrawer } from "@/components/drawers/TerminalDrawer";
import { ChangesTab } from "./ChangesTab.tsx";
import { FleetTab } from "./FleetTab.tsx";
import { MemoryTab, type Lessons } from "./MemoryTab.tsx";
import { SideButton } from "./SideButton.tsx";
import { SideTabs } from "./SideTabs.tsx";

/** What he most likely opens the side for. */
export function tabFor(run: RunState): SideTab {
  const crew = pendingAsks(run).length || Object.keys(run.helpers).length || run.plan.length || run.swarmPosts.length;
  return !crew && run.changes[run.turnId]?.files.length ? "changes" : "fleet";
}

export function Panel({ sessionId, run, tab, onTab, helper, onHelper, onClose, previewBase, vaultPath, lessons }: {
  /** Null before there is a run. */
  sessionId: string | null;
  run: RunState;
  tab: SideTab;
  onTab: (t: SideTab) => void;
  helper: string | null;
  onHelper: (id: string | null) => void;
  onClose: () => void;
  previewBase: string | null;
  vaultPath: string;
  lessons: Lessons | null;
}) {
  const asks = pendingAsks(run).length;
  const counts = {
    fleet: asks || workingHelpers(run).length,
    changes: run.changes[run.turnId]?.files.length ?? 0,
    memory: run.noted.length,
  };
  const sheet = tab === "files" || tab === "preview" || tab === "terminal";

  return (
    <aside aria-label="Side panel" className="flex h-full min-h-0 flex-col bg-canvas pt-2 max-[759px]:pt-0">
      <div className="flex h-13 shrink-0 items-center gap-2 pr-5 pl-2 max-[759px]:pr-3">
        <SideTabs tab={tab} counts={counts} asks={asks > 0} onTab={onTab} />
        <SideButton open onClick={onClose} />
      </div>
      <div
        id="side-tabpanel"
        role="tabpanel"
        aria-labelledby={"tab-" + tab}
        tabIndex={sheet ? undefined : 0}
        className={cn("min-h-0 flex-1", sheet ? "mx-2 mb-2 overflow-hidden rounded-sheet bg-surface shadow-sheet" : "overflow-y-auto px-2 pt-1 pb-4")}
      >
        {tab === "fleet" && <FleetTab run={run} sessionId={sessionId} selected={helper} onSelect={onHelper} />}
        {tab === "changes" && <ChangesTab run={run} sessionId={sessionId} />}
        {tab === "memory" && <MemoryTab run={run} vaultPath={vaultPath} lessons={lessons} />}
        {sheet && !sessionId && <p className="p-4 text-meta text-ink-2">This opens with a run.</p>}
        {tab === "files" && sessionId && <FileDrawer sessionId={sessionId} />}
        {tab === "preview" && sessionId && <PreviewDrawer sessionId={sessionId} run={run} previewBase={previewBase} />}
        {tab === "terminal" && sessionId && <TerminalDrawer sessionId={sessionId} />}
      </div>
    </aside>
  );
}