// The side's six tabs, in words; where words do not fit, in icons of one width with the names as tips. Every tab
// keeps its place: the columns are fixed, and a count lies on the tab instead of pushing it.
import { useRef, type KeyboardEvent } from "react";
import { Brain, Eye, FileDiff, FolderTree, Terminal, Users } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { backToWords } from "@/app/useSide";
import { KEY } from "@/app/shortcuts";
import type { SideTab } from "@/lib/types";
import { cn } from "@/lib/utils";

/** These three can have a count, and keep room for it beside their word, so the word does not move when one comes. A wider
 *  side has that room as it is. */
const COUNTED: SideTab[] = ["fleet", "changes", "memory"];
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
      <div role="tablist" aria-label="Side panel" className="grid grid-cols-6 rounded-control bg-track p-0.5 @min-[370px]:grid-cols-[56fr_81fr_38fr_58fr_65fr_76fr]">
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
            className={cn("relative flex h-7 min-w-0 items-center justify-center rounded-chip text-meta font-medium transition-colors duration-(--press) pointer-coarse:h-10", COUNTED.includes(id) && "@min-[370px]:pr-4", (counts[id] ?? 0) < 10 && "@min-[400px]:pr-1.5", tab === id ? "bg-surface text-ink shadow-sheet" : "text-ink-2 hover:text-ink")}
          >
            <Icon className="size-4 @min-[370px]:hidden" aria-hidden="true" />
            <span className="sr-only @min-[370px]:not-sr-only">{label}</span>
            {Boolean(counts[id]) && (
              <Badge tone={id === "fleet" && asks ? "warn" : "quiet"} className="absolute -top-1 right-0 h-4 min-w-4 px-1 @min-[370px]:top-1/2 @min-[370px]:right-px @min-[370px]:-translate-y-1/2">{counts[id]}</Badge>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}