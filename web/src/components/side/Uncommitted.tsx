// The last part of Changes: the branch the project is on and the files not committed yet, each with its diff.
import { useCallback, useEffect, useState } from "react";
import { GitBranch, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { api, errText, sessionUrl } from "@/lib/api";
import { plural } from "@/lib/tool-text";
import { GitFileRow, type GitFile } from "./GitFileRow.tsx";

type GitStatus = { isRepo: boolean; branch: string | null; ahead: number; behind: number; files: GitFile[] };

/** A longer list is folded after this many. */
const FIRST = 8;

/** `stamp` changes when the work may have touched the folder: Git is asked again. */
export function Uncommitted({ sessionId, stamp }: { sessionId: string; stamp: string }) {
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const [all, setAll] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await api<GitStatus>(sessionUrl(sessionId, "git/status")));
      setError("");
      setRound((n) => n + 1);
    } catch (e) {
      setError(errText(e));
    }
  }, [sessionId]);

  useEffect(() => {
    void load();
  }, [load, stamp]);
  useEffect(() => {
    setStatus(null);
    setAll(false);
  }, [sessionId]);

  const files = status?.files ?? [];
  return (
    <section aria-label="Not committed yet" className="card pb-2.5">
      <div className="flex items-center gap-2 pt-2 pr-2 pl-4">
        <h3 className="flex-1 font-medium">Not committed yet</h3>
        <Button variant="ghost" size="icon" aria-label="Look again" onClick={() => void load()}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      {status?.branch && (
        <p className="flex min-w-0 items-center gap-2 px-4 pb-1.5">
          <GitBranch className="size-3.5 shrink-0 text-icon" aria-hidden="true" />
          <span className="min-w-0 truncate font-mono text-xs">{status.branch}</span>
          {status.ahead > 0 && <Badge tone="info">{status.ahead} ahead</Badge>}
          {status.behind > 0 && <Badge tone="warn">{status.behind} behind</Badge>}
        </p>
      )}
      {error ? (
        <p role="alert" className="mx-2.5 rounded-control bg-bad-soft px-3 py-2 text-xs text-bad">{error}</p>
      ) : !status ? (
        <p className="px-4 text-meta text-ink-2">Looking for changes…</p>
      ) : !status.isRepo ? (
        <p className="px-4 text-meta text-ink-2">This folder does not use Git, so there is nothing to list here.</p>
      ) : files.length === 0 ? (
        <p className="px-4 text-meta text-ink-2">Nothing has changed since the last commit.</p>
      ) : (
        <ul className="space-y-1 px-2.5">
          {(all ? files : files.slice(0, FIRST)).map((f) => <GitFileRow key={sessionId + f.path} sessionId={sessionId} file={f} round={round} />)}
        </ul>
      )}
      {!all && files.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} className="row mx-1.5 min-h-8 px-2.5 text-meta text-accent">Show all {plural(files.length, "file")}</button>
      )}
    </section>
  );
}