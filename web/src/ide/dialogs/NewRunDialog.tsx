import { useEffect, useState } from "react";
import { Check, Folder } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { maskHome, resolveHome } from "@/lib/format";
import type { AppState } from "@/lib/types";
import { SHELL } from "./shared";

export function NewRunDialog({
  open,
  onOpenChange,
  state,
  activeProjectId,
  onStart,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: AppState;
  activeProjectId: string | null;
  onStart: (projectId: string) => Promise<void>;
}) {
  const fallback = activeProjectId || state.projects[0]?.id || null;
  const [selected, setSelected] = useState<string | null>(fallback);
  const [busy, setBusy] = useState(false);
  const home = resolveHome(state);

  useEffect(() => {
    if (open) {
      setSelected(fallback);
      setBusy(false);
    }
  }, [open, fallback]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={SHELL}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-title font-medium">Start a run</DialogTitle>
          <DialogDescription className="text-sm leading-5 text-ink-2">
            Fleet opens a fresh channel in the workspace you pick. Nothing runs until you send a goal.
          </DialogDescription>
        </DialogHeader>

        {state.projects.length === 0 ? (
          <p className="text-sm leading-5 text-ink-2">Add a workspace first, then start a run inside it.</p>
        ) : (
          <ul className="space-y-1">
            {state.projects.map((p) => {
              const chosen = p.id === selected;
              return (
                <li key={p.id}>
                  <Button
                    variant="ghost"
                    aria-pressed={chosen}
                    onClick={() => setSelected(p.id)}
                    className={cn(
                      "h-auto min-h-11 w-full justify-start gap-2 whitespace-normal px-2.5 py-2 text-left text-sm font-normal",
                      chosen ? "bg-track text-ink hover:bg-track" : "text-ink-2",
                    )}
                  >
                    <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{p.name}</span>
                      <span className="block truncate font-mono text-xs leading-5 text-ink-3">{maskHome(p.path, home)}</span>
                    </span>
                    {chosen ? <Check className="size-4 shrink-0 text-blue" aria-hidden="true" /> : null}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="bg-track/50 text-ink">
            Cancel
          </Button>
          <Button
            variant="default"

            disabled={!selected || busy}
            onClick={async () => {
              if (!selected) return;
              setBusy(true);
              try {
                await onStart(selected);
              } finally {
                setBusy(false);
              }
            }}
          >
            Start run
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
