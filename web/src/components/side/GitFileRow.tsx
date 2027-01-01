// One file that is not committed yet: a click shows what changed in it since the last commit.
import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { DiffView } from "@/components/DiffView";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { api, errText, sessionUrl } from "@/lib/api";
import type { DiffPreview } from "@/lib/types";

export type GitFile = {
  path: string;
  code: string;
  status: "added" | "modified" | "deleted" | "renamed" | "untracked";
  staged: boolean;
  masked: boolean;
};

const FILE_TONE: Record<GitFile["status"], [string, BadgeTone]> = {
  added: ["Added", "good"],
  modified: ["Changed", "info"],
  deleted: ["Deleted", "bad"],
  renamed: ["Renamed", "warn"],
  untracked: ["New", "quiet"],
};

export function GitFileRow({ sessionId, file, round }: { sessionId: string; file: GitFile; round: number }) {
  const [open, setOpen] = useState(false);
  const [diff, setDiff] = useState<DiffPreview | null>(null);
  const [problem, setProblem] = useState("");
  const [label, tone] = FILE_TONE[file.status];

  // Read again after every refresh, so an open file does not keep old lines.
  useEffect(() => {
    if (!open) return;
    let gone = false;
    setProblem("");
    api<DiffPreview>(sessionUrl(sessionId, "git/diff") + "?path=" + encodeURIComponent(file.path))
      .then((body) => !gone && setDiff(body))
      .catch((e) => !gone && setProblem(errText(e)));
    return () => {
      gone = true;
    };
  }, [open, sessionId, file.path, round]);

  const row = (
    <>
      {file.masked && <Lock className="size-3.5 shrink-0 text-icon" aria-hidden="true" />}
      <span className="min-w-0 flex-1 truncate font-mono text-xs">{file.path}</span>
      <Badge tone={file.masked ? "quiet" : tone}>{file.masked ? "Hidden" : label}</Badge>
    </>
  );
  // A hidden file stays closed, and a whole new folder has no lines of its own.
  if (file.masked || file.path.endsWith("/")) return <li className="flex min-h-8 items-center gap-2 px-2">{row}</li>;
  return (
    <li className="space-y-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="row min-h-8 px-2">{row}</button>
      {open && problem && <p role="alert" className="px-2 text-xs text-bad">{problem}</p>}
      {open && !problem && (diff ? <DiffView diff={diff} /> : <p className="px-2 text-xs text-ink-3">Reading…</p>)}
    </li>
  );
}