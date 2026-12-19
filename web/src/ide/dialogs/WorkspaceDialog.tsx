import { useEffect, useState } from "react";
import { ArrowLeft, Check, Folder, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { maskHome, resolveHome } from "@/lib/format";
import type { AppState, ProjectRec } from "@/lib/types";
import { FolderBrowser } from "../FolderBrowser";
import { SHELL, errorText } from "./shared";

export function WorkspaceDialog({
  open,
  onOpenChange,
  state,
  activeProjectId,
  onSelectProject,
  onPickFolder,
  onRemoveProject,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: AppState;
  activeProjectId: string | null;
  onSelectProject: (project: ProjectRec) => void;
  onPickFolder: (path: string) => Promise<void>;
  onRemoveProject: (projectId: string) => Promise<void>;
}) {
  const [browsing, setBrowsing] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const home = resolveHome(state);

  useEffect(() => {
    if (open) setBrowsing(state.projects.length === 0);
  }, [open, state.projects.length]);

  useEffect(() => {
    if (open) {
      setConfirmingId(null);
      setBusyId(null);
      setError(null);
    }
  }, [open]);

  const confirmRemove = async (p: ProjectRec) => {
    setBusyId(p.id);
    setError(null);
    try {
      await onRemoveProject(p.id);
      setConfirmingId(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={SHELL}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-title font-medium">Workspaces</DialogTitle>
          <DialogDescription className="text-sm leading-5 text-ink-2">
            {browsing ? "Folders on this machine. Fleet reads only the folder you open." : "Pick a workspace, or add another folder from this machine."}
          </DialogDescription>
        </DialogHeader>

        {browsing ? (
          <div className="space-y-2">
            {state.projects.length > 0 ? (
              <Button variant="ghost" size="sm" onClick={() => setBrowsing(false)} className="-ml-1 text-ink-2">
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Back to workspaces
              </Button>
            ) : null}
            <FolderBrowser
              onPick={async (path) => {
                await onPickFolder(path);
                setBrowsing(false);
              }}
              pickLabel="Open this workspace"
            />
          </div>
        ) : (
          <div className="space-y-3">
            <ul className="space-y-1">
              {state.projects.map((p) => {
                const active = p.id === activeProjectId;
                const confirming = confirmingId === p.id;
                const busy = busyId === p.id;
                const runCount = state.sessions.filter((s) => s.projectId === p.id).length;
                return (
                  <li key={p.id}>
                    {confirming ? (
                      <div className="rounded-lg border border-hairline bg-track p-2.5">
                        <p className="text-sm leading-5 text-ink">Remove workspace {p.name}?</p>
                        <p className="mt-0.5 text-xs leading-5 text-ink-3">
                          This removes the workspace and its {runCount} {runCount === 1 ? "run" : "runs"} from Fleet. The folder on disk is not deleted.
                        </p>
                        {error ? (
                          <p role="alert" className="mt-1.5 text-xs leading-5 text-destructive-foreground">
                            {error}
                          </p>
                        ) : null}
                        <div className="mt-2 flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="xs"
                            autoFocus
                            disabled={busy}
                            onClick={() => {
                              setConfirmingId(null);
                              setError(null);
                            }}
                            className="bg-surface text-ink"
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="destructive-outline"
                            size="xs"
                            loading={busy}
                            disabled={busy}
                            onClick={() => void confirmRemove(p)}
                          >
                            Remove workspace
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          aria-current={active ? "true" : undefined}
                          onClick={() => onSelectProject(p)}
                          className={cn(
                            "h-auto min-h-11 min-w-0 flex-1 justify-start gap-2 whitespace-normal px-2.5 py-2 text-left text-sm font-normal",
                            active ? "bg-track text-ink hover:bg-track" : "text-ink-2",
                          )}
                        >
                          <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-ink">{p.name}</span>
                            <span className="block truncate font-mono text-xs leading-5 text-ink-3">{maskHome(p.path, home)}</span>
                          </span>
                          {active ? <Check className="size-4 shrink-0 text-blue" aria-hidden="true" /> : null}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={"Remove workspace " + p.name}
                          title="Remove workspace"
                          onClick={() => {
                            setConfirmingId(p.id);
                            setError(null);
                          }}
                          className="shrink-0 text-ink-3"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <Button variant="outline" onClick={() => setBrowsing(true)} className="w-full bg-track/50 text-ink">
              <Plus className="size-4" aria-hidden="true" />
              Add a folder
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
