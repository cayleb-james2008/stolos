// The fleet beside the chat: who works on what, what changed, what it knows.
import { useRef, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { pendingAsks, workingHelpers } from "@/lib/run-view";
import type { RunState } from "@/lib/run-state";
import { cn } from "@/lib/utils";
import { ChangesTab } from "./ChangesTab.tsx";
import { FleetTab } from "./FleetTab.tsx";
import { MemoryTab, type Lessons } from "./MemoryTab.tsx";

export type Tab = "fleet" | "changes" | "memory";
const TABS: Array<[Tab, string]> = [["fleet", "Fleet"], ["changes", "Changes"], ["memory", "Memory"]];

/** What he most likely opens the panel for. */
export function tabFor(run: RunState): Tab {
  const crew = pendingAsks(run).length || Object.keys(run.helpers).length || run.plan.length;
  return !crew && run.changes[run.turnId]?.files.length ? "changes" : "fleet";
}

export function Panel({ sessionId, run, tab, onTab, helper, onHelper, onClose, vaultPath, lessons }: {
  sessionId: string | null;
  run: RunState;
  tab: Tab;
  onTab: (t: Tab) => void;
  helper: string | null;
  onHelper: (id: string | null) => void;
  /** Only where the panel lies over the chat; elsewhere the header's button closes it. */
  onClose?: () => void;
  vaultPath: string;
  lessons: Lessons | null;
}) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const asks = pendingAsks(run).length;
  const counts: Record<Tab, number> = { fleet: asks || workingHelpers(run).length, changes: run.changes[run.turnId]?.files.length ?? 0, memory: run.noted.filter((n) => !n.kept).length };
  const index = TABS.findIndex(([id]) => id === tab);

  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i + 2 : e.key === "Home" ? 0 : e.key === "End" ? 2 : null;
    if (next === null) return;
    e.preventDefault();
    onTab(TABS[next % 3]![0]);
    buttons.current[next % 3]?.focus();
  };

  return (
    <aside aria-label="Fleet, changes and memory" className="flex h-full min-h-0 flex-col pt-2">
      <div className="flex h-13 shrink-0 items-center gap-2 px-3">
        <div role="tablist" aria-label="Side panel" className="relative grid flex-1 grid-cols-3 rounded-control bg-ink/5 p-0.5">
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-chip bg-surface shadow-sheet transition-transform duration-200 ease-house" style={{ transform: "translateX(" + index * 100 + "%)" }} />
          {TABS.map(([id, label], i) => (
            <button
              key={id}
              ref={(el) => { buttons.current[i] = el; }}
              id={"tab-" + id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls="side-tabpanel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => onTab(id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn("relative flex h-7 items-center justify-center gap-1.5 rounded-chip text-meta font-medium transition-colors duration-150 pointer-coarse:h-10", tab === id ? "text-ink" : "text-ink-2 hover:text-ink")}
            >
              {label}
              {counts[id] > 0 && <Badge tone={id === "fleet" && asks ? "warn" : "quiet"} className="h-4.5 min-w-4.5 px-1">{counts[id]}</Badge>}
            </button>
          ))}
        </div>
        {onClose && (
          <Button variant="ghost" size="icon" aria-label="Close the side panel" onClick={onClose}>
            <X className="size-4" aria-hidden="true" />
          </Button>
        )}
      </div>
      <div id="side-tabpanel" role="tabpanel" aria-labelledby={"tab-" + tab} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-4">
        {tab === "fleet" && <FleetTab run={run} sessionId={sessionId} selected={helper} onSelect={onHelper} />}
        {tab === "changes" && <ChangesTab run={run} />}
        {tab === "memory" && <MemoryTab run={run} sessionId={sessionId} vaultPath={vaultPath} lessons={lessons} />}
      </div>
    </aside>
  );
}