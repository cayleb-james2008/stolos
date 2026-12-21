import { useCallback, useEffect, useState } from "react";
import { FileDiff } from "lucide-react";
import { toast } from "sonner";
import type { Slots } from "@/chrome/FocusSheet";
import { Button } from "@/components/ui/button";
import { DiffView } from "@/components/fleet/DiffView";
import { api } from "@/lib/api";
import { collectRunChanges, collectUndoResults, undoStateForPath } from "@/lib/changes";
import { fmtBytes, fmtClockSec } from "@/lib/format";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import type { SnapshotMeta } from "@/lib/types";

export function RunChanges({
  slots,
  transcript,
  title,
  sessionId,
}: {
  slots: Slots;
  transcript: TranscriptState;
  title: string;
  sessionId: string;
}) {
  const S = slots;
  const groups = collectRunChanges(transcript);
  const undoResults = collectUndoResults(transcript);
  const latestUndo = undoResults.length ? undoResults[undoResults.length - 1] : null;
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadSnapshots = useCallback(async () => {
    try {
      const res = await api<{ snapshots: SnapshotMeta[] }>("/api/sessions/" + encodeURIComponent(sessionId) + "/snapshots");
      setSnapshots(Array.isArray(res.snapshots) ? res.snapshots : []);
    } catch {
      setSnapshots([]);
    }
  }, [sessionId]);

  useEffect(() => {
    void loadSnapshots();
  }, [loadSnapshots]);

  const restore = async (snap: SnapshotMeta) => {
    setBusyId(snap.id);
    try {
      await api("/api/sessions/" + encodeURIComponent(sessionId) + "/snapshots/" + encodeURIComponent(snap.id) + "/restore", {
        body: {},
      });
      toast("Restored " + snap.path);
      setConfirmId(null);
      await loadSnapshots();
    } catch (e) {
      toast("Restore failed: " + String((e as Error).message || e));
    } finally {
      setBusyId(null);
    }
  };

  const snapshotsFor = (path: string) => snapshots.filter((s) => s.path === path);

  return (
    <div className="max-h-[min(80dvh,760px)] overflow-y-auto p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <S.Title className="text-title font-medium leading-7 text-ink">Changes</S.Title>
          <S.Sub className="mt-1 block truncate text-sm text-ink-2">{title}</S.Sub>
        </div>
        <S.Close />
      </div>
      <S.Desc className="mt-2 block text-xs leading-5 text-ink-3">
        Every file this run changed, with the diff preview Fleet showed when the edit was approved. File edits made through the edit tools or the file API can be restored to their state before the edit.
      </S.Desc>

      {latestUndo ? (
        <div
          data-testid="changes-undo-summary"
          className={
            "mt-3 rounded-lg border p-3 text-xs leading-5 " +
            (latestUndo.status === "undone" ? "border-hairline bg-track/40 text-ink-2" : "border-warning/40 bg-warning/10 text-ink")
          }
        >
          <span className="font-medium text-ink">{latestUndo.status === "undone" ? "Turn undone" : "Turn partially undone"}</span>
          <span className="ml-2">{latestUndo.summary}</span>
        </div>
      ) : null}

      {groups.length === 0 ? (
        <p className="mt-4 rounded-lg border border-hairline bg-track/40 p-3 text-sm leading-5 text-ink-2">
          No files changed yet. Approved edits and shell writes appear here as the run works.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {groups.map((g) => {
            const groupSnaps = g.path ? snapshotsFor(g.path) : [];
            const undoState = g.path ? undoStateForPath(undoResults, g.path) : null;
            const shellUndo = !g.path ? latestUndo : null;
            return (
              <section
                key={g.path || "shell"}
                aria-label={"Changes to " + (g.path || "shell commands")}
                className="rounded-lg border border-hairline bg-track/40 p-3"
              >
                <div className="flex items-center gap-2">
                  <FileDiff className="size-3.5 shrink-0 text-icon" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs leading-5 text-ink-2" title={g.path || "Shell command"}>
                    {g.path || "Shell command"}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-ink-3">
                    {g.edits} {g.edits === 1 ? "edit" : "edits"}
                  </span>
                </div>
                {undoState?.restored ? (
                  <p data-testid="change-restored" className="mt-1.5 text-xs leading-5 text-ink-2">
                    Restored to its state before the turn.
                  </p>
                ) : undoState && !undoState.restored ? (
                  <p data-testid="change-not-restored" className="mt-1.5 text-xs leading-5 text-ink">
                    Not restored: {undoState.reason || "the app could not restore this file."}
                  </p>
                ) : g.diffs.length ? (
                  <div className="mt-2 space-y-2">
                    {g.diffs.map((d) => (
                      <DiffView key={d.id} diff={d.diff} maxLines={24} />
                    ))}
                  </div>
                ) : (
                  <p className="mt-1.5 text-xs leading-5 text-ink-3">
                    {g.path
                      ? "No diff preview was captured for this edit."
                      : shellUndo
                        ? shellUndo.summary
                        : "A shell command changed files; no diff preview was recorded. Use Undo this turn on the turn to restore workspace files where possible."}
                  </p>
                )}
                {groupSnaps.length ? (
                  <div className="mt-2 space-y-1.5 border-t border-hairline pt-2">
                    {groupSnaps.map((snap) => (
                      <div key={snap.id} className="flex flex-wrap items-center gap-2 text-xs leading-5 text-ink-3">
                        <span className="min-w-0 flex-1 tabular-nums">
                          {snap.existed ? "Snapshot before edit" : "Before this file existed"}, {fmtClockSec(snap.at)}, {fmtBytes(snap.size)}
                        </span>
                        {confirmId === snap.id ? (
                          <>
                            <span className="text-ink-2">Restore this file? Later edits are overwritten.</span>
                            <Button
                              variant="destructive-outline"
                              size="xs"
                              loading={busyId === snap.id}
                              disabled={busyId !== null}
                              onClick={() => void restore(snap)}
                            >
                              Restore
                            </Button>
                            <Button
                              variant="outline"
                              size="xs"
                              disabled={busyId !== null}
                              onClick={() => setConfirmId(null)}
                              className="bg-surface text-ink"
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="outline"
                            size="xs"
                            disabled={busyId !== null}
                            onClick={() => setConfirmId(snap.id)}
                            className="bg-surface text-ink"
                          >
                            Restore…
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
