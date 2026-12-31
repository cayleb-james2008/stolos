// The Git drawer: where the run works, what has changed there, and Merge or Discard for a run with its own copy.
import { useCallback, useEffect, useState } from "react";
import { GitBranch, GitMerge, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useUi } from "@/app/ui";
import { api, errText, sessionUrl } from "@/lib/api";
import type { RunState } from "@/lib/run-state";
import type { SessionRec, WorktreeInfo } from "@/lib/types";
import { GitFileRow, type GitFile } from "./GitFileRow.tsx";

type GitStatus = {
  isRepo: boolean;
  branch: string | null;
  ahead: number;
  behind: number;
  files: GitFile[];
  worktree?: WorktreeInfo | null;
};

export function GitDrawer({
  sessionId,
  session,
  run,
  onRefreshState,
}: {
  sessionId: string;
  session: SessionRec;
  run: RunState;
  onRefreshState: () => Promise<void>;
}) {
  const { showDiff } = useUi();
  const [status, setStatus] = useState<GitStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<GitStatus>(sessionUrl(sessionId, "git/status"));
      setStatus(res);
      setError("");
      setRound((n) => n + 1);
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    setConfirmDiscard(false);
    setNotice("");
    void load();
  }, [load]);

  const worktree = run.worktree ?? session.worktree ?? status?.worktree ?? null;
  const branch = worktree?.branch ?? status?.branch ?? null;
  // Each request that changed files, under his own words for it.
  const asked = new Map<string, string>();
  let last = "A request";
  for (const item of run.items) {
    if (item.kind === "you") last = item.text || last;
    else if ("turnId" in item && !asked.has(item.turnId)) asked.set(item.turnId, last);
  }
  const requests = Object.values(run.changes).filter((c) => c.files.length > 0).slice(-5).reverse();

  const actWorktree = async (action: "merge" | "discard") => {
    if (!worktree) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(sessionUrl(sessionId, "worktree/" + action), {});
      setConfirmDiscard(false);
      setNotice(action === "merge" ? "Merged into " + worktree.baseRef + "." : "Its changes are thrown away.");
      await onRefreshState();
      await load();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-hairline px-3 py-2">
        <GitBranch className="size-4 shrink-0 text-icon" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{branch || "Git"}</span>
        {status && status.ahead > 0 && <Badge tone="info">+{status.ahead}</Badge>}
        {status && status.behind > 0 && <Badge tone="warn">-{status.behind}</Badge>}
        <Button variant="ghost" size="icon" aria-label="Look again" onClick={() => void load()}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {error && <p role="alert" className="rounded-control bg-bad-soft px-3 py-2 text-xs text-bad">{error}</p>}
        {notice && <p role="status" className="rounded-control bg-good-soft px-3 py-2 text-xs text-good">{notice}</p>}

        {!loading && status?.isRepo && (
          <section aria-label="Where it works" className="card space-y-3 p-4">
            {worktree ? (
              <>
                <p className="text-meta text-ink-2">
                  This run works in its own copy of the project. Merge puts its changes into {worktree.baseRef}; Discard throws them away.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" disabled={busy} onClick={() => void actWorktree("merge")}>
                    <GitMerge className="size-3.5" aria-hidden="true" />
                    Merge
                  </Button>
                  {!confirmDiscard ? (
                    <Button variant="danger" size="sm" disabled={busy} onClick={() => setConfirmDiscard(true)}>
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      Discard
                    </Button>
                  ) : (
                    <>
                      <Button variant="danger" size="sm" disabled={busy} onClick={() => void actWorktree("discard")}>Confirm discard</Button>
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirmDiscard(false)}>Keep</Button>
                    </>
                  )}
                </div>
              </>
            ) : (
              <p className="text-meta text-ink-2">This run works in the project folder itself, so its changes are already there.</p>
            )}
          </section>
        )}

        <section aria-label="Changed files" className="card space-y-2.5 p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-medium">Changed files</h3>
            {status?.isRepo && <span className="nums text-ink-3">{status.files.length}</span>}
          </div>
          {loading && !status ? (
            <p className="text-meta text-ink-2">Looking for changes…</p>
          ) : !status?.isRepo ? (
            <p className="text-meta text-ink-2">This folder does not use Git, so there is nothing to list here.</p>
          ) : status.files.length === 0 ? (
            <p className="text-meta text-ink-2">Nothing has changed since the last commit.</p>
          ) : (
            <ul className="space-y-1">
              {status.files.map((f) => <GitFileRow key={sessionId + f.path} sessionId={sessionId} file={f} round={round} />)}
            </ul>
          )}
        </section>

        {requests.length > 0 && (
          <section aria-label="Changes by request" className="card space-y-2 p-4">
            <h3 className="font-medium">What each request changed</h3>
            <ul className="space-y-1">
              {requests.map((c) => (
                <li key={c.turnId}>
                  <button type="button" onClick={() => showDiff(c.turnId)} className="row min-h-8 px-2 text-meta">
                    <span className="min-w-0 flex-1 truncate">{asked.get(c.turnId) ?? "A request"}</span>
                    <span className="nums text-ink-3">{c.files.length} {c.files.length === 1 ? "file" : "files"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
