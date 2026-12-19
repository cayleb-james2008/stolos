import { FileDiff } from "lucide-react";
import type { Slots } from "@/chrome/FocusSheet";
import { DiffView } from "@/components/fleet/DiffView";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { collectRunChanges } from "@/lib/changes";

export function RunChanges({
  slots,
  transcript,
  title,
}: {
  slots: Slots;
  transcript: TranscriptState;
  title: string;
}) {
  const S = slots;
  const groups = collectRunChanges(transcript);
  return (
    <div className="max-h-[min(80dvh,760px)] overflow-y-auto p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <S.Title className="text-title font-semibold leading-7 text-ink">Changes</S.Title>
          <S.Sub className="mt-1 block truncate text-sm text-ink-2">{title}</S.Sub>
        </div>
        <S.Close />
      </div>
      <S.Desc className="mt-2 block text-xs leading-5 text-ink-3">
        Every file this run changed, with the diff preview Fleet showed when the edit was approved.
      </S.Desc>

      {groups.length === 0 ? (
        <p className="mt-4 rounded-lg border border-hairline bg-track/40 p-3 text-sm leading-5 text-ink-2">
          No files changed yet. Approved edits and shell writes appear here as the run works.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {groups.map((g) => (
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
              {g.diffs.length ? (
                <div className="mt-2 space-y-2">
                  {g.diffs.map((d) => (
                    <DiffView key={d.id} diff={d.diff} maxLines={24} />
                  ))}
                </div>
              ) : (
                <p className="mt-1.5 text-xs leading-5 text-ink-3">
                  {g.path
                    ? "No diff preview was captured for this edit."
                    : "A shell command changed files; no diff preview was recorded."}
                </p>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
