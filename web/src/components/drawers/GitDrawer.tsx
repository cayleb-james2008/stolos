// Git status and isolated worktree drawer: active branch chip, working files, checkpoints, and Merge/Discard actions.
import { useCallback, useEffect, useState } from "react";
import { GitBranch, GitMerge, Lock, RefreshCw, Trash2 } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useUi } from "@/app/ui";
import { api, errText, sessionUrl } from "@/lib/api";
import type { RunState } from "@/lib/run-state";
import type { SessionRec, WorktreeInfo } from "@/lib/types";

type GitFile = {
  path: string;
  code: string;
  status: "added" | "modified" | "deleted" | "renamed" | "untracked";
  staged: boolean;
  masked: boolean;
};

type GitStatus = {
  isRepo: boolean;
  branch: string | null;
  ahead: number;
  behind: number;
  files: GitFile[];
  worktree?: WorktreeInfo | null;
};

const FILE_TONE: Record<GitFile["status"], [string, BadgeTone]> = {
  added: ["Added", "good"],
  modified: ["Modified", "info"],
  deleted: ["Deleted", "bad"],
  renamed: ["Renamed", "quiet"],
  untracked: ["New", "quiet"],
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

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<GitStatus>(sessionUrl(sessionId, "git/status"));
      setStatus(res);
      setError("");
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
  const runFiles = new Set(run.changes[run.turnId]?.files.map((f) => f.path) ?? []);
  const checkpoints = Object.values(run.changes).filter((c) => c.files.length > 0).slice(-5).reverse();

  const actWorktree = async (action: "merge" | "discard") => {
    if (!worktree) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(sessionUrl(sessionId, "worktree/" + action), {});
      setConfirmDiscard(false);
      setNotice(action === "merge" ? "Worktree merged into " + worktree.baseRef + "." : "Worktree discarded.");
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
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{branch || "No repository"}</span>
        {status && status.ahead > 0 && <Badge tone="info">+{status.ahead}</Badge>}
        {status && status.behind > 0 && <Badge tone="warn">-{status.behind}</Badge>}
        <Button variant="ghost" size="icon" aria-label="Refresh git status" onClick={() => void load()}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {error && <p role="alert" className="rounded-control bg-bad-soft px-3 py-2 text-xs text-bad">{error}</p>}
        {notice && <p role="status" className="rounded-control bg-good-soft px-3 py-2 text-xs text-good">{notice}</p>}

        <section aria-label="Worktree" className="card space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-medium">Worktree</h3>
            <Badge tone={worktree ? "info" : "quiet"}>{worktree ? "Isolated" : "Shared folder"}</Badge>
          </div>
          {worktree ? (
            <p className="font-mono text-xs break-all text-ink-2">
              {worktree.branch} into {worktree.baseRef}
            </p>
          ) : (
            <p className="text-meta text-ink-2">No isolated worktree is active for this run.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" disabled={!worktree || busy} onClick={() => void actWorktree("merge")}>
              <GitMerge className="size-3.5" aria-hidden="true" />
              Merge
            </Button>
            {!confirmDiscard ? (
              <Button variant="danger" size="sm" disabled={!worktree || busy} onClick={() => setConfirmDiscard(true)}>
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
        </section>

        <section aria-label="Changed files" className="card space-y-2.5 p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-medium">Working files</h3>
            {status?.isRepo && <span className="nums text-ink-3">{status.files.length}</span>}
          </div>
          {loading ? (
            <p className="text-meta text-ink-2">Checking git status…</p>
          ) : !status?.isRepo ? (
            <p className="text-meta text-ink-2">This folder is not a git repository.</p>
          ) : status.files.length === 0 ? (
            <p className="text-meta text-ink-2">Working tree is clean.</p>
          ) : (
            <ul className="space-y-1">
              {status.files.map((f) => {
                const [label, tone] = FILE_TONE[f.status];
                const canDiff = !f.masked && runFiles.has(f.path);
                const row = (
                  <>
                    {f.masked && <Lock className="size-3.5 shrink-0 text-icon" aria-hidden="true" />}
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">{f.path}</span>
                    <Badge tone={f.masked ? "quiet" : tone}>{f.masked ? "Hidden" : label}</Badge>
                  </>
                );
                return (
                  <li key={f.path}>
                    {canDiff ? (
                      <button type="button" onClick={() => showDiff(run.turnId, f.path)} className="row min-h-8 px-2">{row}</button>
                    ) : (
                      <div className="flex min-h-8 items-center gap-2 px-2">{row}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {checkpoints.length > 0 && (
          <section aria-label="Checkpoints" className="card space-y-2 p-4">
            <h3 className="font-medium">Run checkpoints</h3>
            <ul className="space-y-1">
              {checkpoints.map((c, idx) => (
                <li key={c.turnId}>
                  <button type="button" onClick={() => showDiff(c.turnId)} className="row min-h-8 px-2 text-meta">
                    <span className="min-w-0 flex-1 truncate">Checkpoint {checkpoints.length - idx}</span>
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
