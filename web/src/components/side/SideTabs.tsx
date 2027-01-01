// The side's six tabs, in words with the same room around each; where words do not fit, in icons of one width with the
// names as tips. Every tab keeps its place: only its word gives it its width, and a count beside it pushes nothing.
import { useRef, type KeyboardEvent } from "react";
import { Brain, Eye, FileDiff, FolderTree, Terminal, Users } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { backToWords } from "@/app/useSide";
import { KEY } from "@/app/shortcuts";
import type { SideTab } from "@/lib/types";
import { cn } from "@/lib/utils";

const TABS: Array<{ id: SideTab; label: string; icon: typeof Users; key?: string }> = [
  { id: "fleet", label: "Fleet", icon: Users },
  { id: "changes", label: "Changes", icon: FileDiff, key: KEY.changes },
  { id: "files", label: "Files", icon: FolderTree, key: KEY.files },
  { id: "preview", label: "Preview", icon: Eye },
  { id: "terminal", label: "Terminal", icon: Terminal, key: KEY.terminal },
  { id: "memory", label: "Memory", icon: Brain },
];

export function SideTabs({ tab, counts, asks, onTab }: {
  tab: SideTab;
  counts: Partial<Record<SideTab, number>>;
  /** Something on Fleet waits for him. */
  asks: boolean;
  onTab: (next: SideTab) => void;
}) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? -1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = (to + TABS.length) % TABS.length;
    onTab(TABS[next]!.id);
    buttons.current[next]?.focus();
  };

  return (
    <div className="@container min-w-0 flex-1">
      <div role="tablist" aria-label="Side panel" className="flex rounded-control bg-track p-0.5">
        {TABS.map(({ id, label, icon: Icon, key }, i) => (
          <button
            key={id}
            ref={(el) => { buttons.current[i] = el; }}
            id={"tab-" + id}
            type="button"
            role="tab"
            title={key ? label + " (" + key + ")" : label}
            aria-selected={tab === id}
            aria-controls="side-tabpanel"
            tabIndex={tab === id ? 0 : -1}
            // A click of the mouse or a finger: his next words are for the work, not for the row of tabs.
            onClick={(e) => { onTab(id); if (e.detail) backToWords(); }}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn("relative flex h-7 min-w-0 flex-1 items-center justify-center rounded-chip text-meta font-medium transition-colors duration-(--press) @min-[370px]:flex-auto pointer-coarse:h-10", tab === id ? "bg-surface text-ink shadow-sheet" : "text-ink-2 hover:text-ink")}
          >
            <Icon className="size-4 @min-[370px]:hidden" aria-hidden="true" />
            <span className={"sr-only @min-[370px]:not-sr-only" + (counts[id] ? " @min-[370px]:-translate-x-0.5" : "")}>{label}</span>
            {Boolean(counts[id]) && (
              // Above the next tab, which is lighter when it is the chosen one.
              <span className="z-1 w-0 self-stretch @min-[370px]:relative">
                <Badge tone={id === "fleet" && asks ? "warn" : "quiet"} className={"absolute -top-1 right-0 h-4 min-w-4 px-1 @min-[370px]:top-1/2 @min-[370px]:right-auto @min-[370px]:left-px @min-[370px]:min-w-0 @min-[370px]:-translate-y-1/2 @min-[370px]:bg-transparent @min-[370px]:px-0 @min-[370px]:font-normal" + (id === "fleet" && asks ? "" : " @min-[370px]:text-ink-3")}>{counts[id]! > 99 ? "99+" : counts[id]}</Badge>
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}