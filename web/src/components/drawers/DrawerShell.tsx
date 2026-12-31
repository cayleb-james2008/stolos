// Calm progressive-disclosure workspace drawer shell: docked split on wide screens, right sheet on narrower viewports.
import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { ResizeHandle } from "@/components/ui/ResizeHandle";
import type { RunState } from "@/lib/run-state";
import type { DrawerId, SessionRec } from "@/lib/types";
import { cn } from "@/lib/utils";
import { FileDrawer } from "./FileDrawer.tsx";
import { GitDrawer } from "./GitDrawer.tsx";
import { PreviewDrawer } from "./PreviewDrawer.tsx";
import { TerminalDrawer } from "./TerminalDrawer.tsx";

const TABS: Array<[DrawerId, string]> = [
  ["files", "Files"],
  ["terminal", "Terminal"],
  ["preview", "Preview"],
  ["git", "Git"],
];

const SHEET = { name: "drawer-sheet", label: "Resize the drawer", min: 360, max: 1100 };

export function DrawerShell({
  active,
  overlay,
  session,
  run,
  previewBase,
  onSelect,
  onClose,
  onRefreshState,
}: {
  active: DrawerId | null;
  overlay: boolean;
  session: SessionRec | null;
  run: RunState;
  previewBase: string | null;
  onSelect: (id: DrawerId) => void;
  onClose: () => void;
  onRefreshState: () => Promise<void>;
}) {
  if (!active || !session) return null;
  const current = TABS.find(([id]) => id === active)?.[1] ?? "Workspace";

  const body = (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex h-13 shrink-0 items-center gap-2 border-b border-hairline px-3">
        <div role="tablist" aria-label="Workspace drawer" className="grid flex-1 grid-cols-4 rounded-control bg-track p-0.5">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active === id}
              onClick={() => onSelect(id)}
              className={cn(
                "flex h-7 items-center justify-center rounded-chip px-1 text-xs font-medium transition-colors duration-(--press) pointer-coarse:h-10",
                active === id ? "bg-surface text-ink shadow-sheet" : "text-ink-2 hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon" aria-label="Close drawer" onClick={onClose}>
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {active === "files" && <FileDrawer sessionId={session.id} />}
        {active === "terminal" && <TerminalDrawer sessionId={session.id} />}
        {active === "preview" && <PreviewDrawer sessionId={session.id} run={run} previewBase={previewBase} />}
        {active === "git" && <GitDrawer sessionId={session.id} session={session} run={run} onRefreshState={onRefreshState} />}
      </div>
    </div>
  );

  if (overlay) {
    return (
      <Dialog open onClose={onClose} label={current + " drawer"} side="right" width={460} resize={SHEET}>
        {body}
      </Dialog>
    );
  }

  return (
    <div className="column-drawer my-2 mr-2">
      <section aria-label={current + " drawer"} className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-sheet bg-surface shadow-sheet">
        {body}
      </section>
      <ResizeHandle name="drawer" label="Resize the drawer" edge="left" min={320} max={1000} />
    </div>
  );
}
