import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ProjectRec, SessionRec } from "@/lib/types";
import { SHELL, errorText } from "./shared";

function RunManageBody({
  session,
  project,
  onRename,
  onRemove,
  onClose,
  onBusyChange,
}: {
  session: SessionRec;
  project: ProjectRec | null;
  onRename: (id: string, title: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onClose: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [title, setTitle] = useState(session.title || "");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"rename" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const markBusy = (state: "rename" | "remove" | null) => {
    setBusy(state);
    onBusyChange(state !== null);
  };

  const submitRename = async () => {
    const clean = title.trim();
    if (!clean) {
      setError("Enter a run name.");
      return;
    }
    markBusy("rename");
    setError(null);
    try {
      await onRename(session.id, clean);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      markBusy(null);
    }
  };

  const submitRemove = async () => {
    if (!confirming) return;
    markBusy("remove");
    setError(null);
    try {
      await onRemove(session.id);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      markBusy(null);
    }
  };

  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle className="text-title font-medium">Manage run</DialogTitle>
        <DialogDescription className="text-sm leading-5 text-ink-2">
          Rename or remove this run in {project?.name || "its workspace"}.
        </DialogDescription>
      </DialogHeader>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submitRename();
        }}
      >
        <label htmlFor="run-manage-name" className="block text-sm font-medium text-ink">
          Run name
        </label>
        <Input
          id="run-manage-name"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          placeholder="Name this run"
          disabled={busy !== null}
          className="h-8 text-sm"
        />
        <div className="flex items-center justify-end gap-2">
          <Button variant="default" size="sm" type="submit" loading={busy === "rename"} disabled={!title.trim() || busy !== null}>
            Save name
          </Button>
        </div>
      </form>

      <div className="border-t border-hairline pt-3">
        <h3 className="text-sm font-medium text-ink">Remove run</h3>
        <p className="mt-0.5 text-xs leading-5 text-ink-3">
          Deletes this run's transcript and proof. Other runs and the workspace stay.
        </p>
        {confirming ? (
          <div className="mt-2.5 space-y-2 rounded-lg border border-hairline bg-track p-2.5">
            <p className="text-sm leading-5 text-ink">
              Remove <span className="font-medium">{session.title || "Untitled run"}</span>?
            </p>
            <p className="text-xs leading-5 text-ink-3">This cannot be undone.</p>
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="outline"
                size="xs"
                autoFocus
                disabled={busy !== null}
                onClick={() => {
                  setConfirming(false);
                  setError(null);
                }}
                className="bg-surface text-ink"
              >
                Cancel
              </Button>
              <Button
                variant="destructive-outline"
                size="xs"
                loading={busy === "remove"}
                disabled={busy !== null}
                onClick={() => void submitRemove()}
              >
                Remove run
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="destructive-outline"
            size="sm"
            disabled={busy !== null}
            onClick={() => {
              setConfirming(true);
              setError(null);
            }}
            className="mt-2"
          >
            Remove run
          </Button>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-sm leading-5 text-destructive-foreground">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={busy !== null} className="bg-track/50 text-ink">
          Close
        </Button>
      </div>
    </>
  );
}

export function RunManageDialog({
  open,
  onOpenChange,
  session,
  project,
  onRename,
  onRemove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: SessionRec | null;
  project: ProjectRec | null;
  onRename: (id: string, title: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return;
    onOpenChange(next);
  };
  return (
    <Dialog open={open && !!session} onOpenChange={handleOpenChange}>
      <DialogContent className={SHELL}>
        {session ? (
          <RunManageBody
            key={session.id}
            session={session}
            project={project}
            onRename={onRename}
            onRemove={onRemove}
            onClose={() => onOpenChange(false)}
            onBusyChange={setBusy}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
