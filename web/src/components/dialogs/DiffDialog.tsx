// The diff, big: the files on the left, the chosen one beside them.
import { useEffect, useState } from "react";
import { Counts, DiffView } from "@/components/DiffView";
import { Dialog, DialogHead } from "@/components/ui/Dialog";
import { api, errText, sessionUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { DiffPreview, FileChange } from "@/lib/types";

export type DiffTarget = { turn: string; path?: string };

export function DiffDialog({ sessionId, target, onClose }: { sessionId: string | null; target: DiffTarget | null; onClose: () => void }) {
  const [files, setFiles] = useState<FileChange[] | null>(null);
  const [path, setPath] = useState("");
  const [diff, setDiff] = useState<DiffPreview | null>(null);
  const [problem, setProblem] = useState("");
  const query = "?turn=" + encodeURIComponent(target?.turn ?? "");

  useEffect(() => {
    setFiles(null);
    setDiff(null);
    setProblem("");
    setPath(target?.path ?? "");
    if (!sessionId || !target) return;
    api<{ files: FileChange[] }>(sessionUrl(sessionId, "changes") + query)
      .then(({ files: list }) => {
        setFiles(list);
        setPath((p) => p || list[0]?.path || "");
      })
      .catch((e) => setProblem(errText(e)));
  }, [sessionId, target]);

  useEffect(() => {
    setDiff(null);
    if (!sessionId || !target || !path) return;
    let gone = false;
    api<DiffPreview>(sessionUrl(sessionId, "diff") + query + "&path=" + encodeURIComponent(path))
      .then((body) => !gone && setDiff(body))
      .catch((e) => !gone && setProblem(errText(e)));
    return () => {
      gone = true;
    };
  }, [sessionId, target, path]);

  // A lost file has a note in place of its lines, so it is read like any diff.
  const chosen = files?.find((f) => f.path === path);
  const binary = chosen?.binary && !chosen.note;
  return (
    <Dialog open={Boolean(target)} onClose={onClose} label="Changes" width={1120}>
      <DialogHead title={target?.turn === "all" ? "Everything this run changed" : "Changes"} onClose={onClose} />
      <div className="flex max-h-[74dvh] min-h-80 flex-col border-t border-hairline md:flex-row">
        <ul aria-label="Changed files" className="max-h-36 shrink-0 space-y-0.5 overflow-y-auto border-b border-hairline p-3 md:max-h-none md:w-72 md:border-r md:border-b-0">
          {files?.map((f) => (
            <li key={f.path}>
              <button type="button" aria-current={f.path === path || undefined} onClick={() => setPath(f.path)} className={cn("row min-h-8 px-2.5", f.path === path && "bg-track")}>
                <span className="min-w-0 flex-1 truncate font-mono text-xs" dir="rtl"><bdi>{f.path}</bdi></span>
                <Counts added={f.added} removed={f.removed} />
              </button>
            </li>
          ))}
          {files?.length === 0 && <li className="px-2.5 py-1.5 text-ink-2">No files changed.</li>}
        </ul>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4">
          {problem ? <p role="alert" className="text-bad">{problem}</p>
            : binary ? <p className="text-ink-2">This file is not text.</p>
            : diff ? (
              <>
                <p className="mb-2 font-mono text-xs break-all">{path}</p>
                <DiffView diff={diff} tall />
              </>
            ) : path ? <p className="text-ink-3">Reading the change</p> : null}
        </div>
      </div>
    </Dialog>
  );
}
