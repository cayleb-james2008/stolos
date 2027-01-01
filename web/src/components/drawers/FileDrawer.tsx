// Lazy read-only workspace file tree and Geist Mono file viewer with quiet secret-masked notices.
import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, FileText, Folder, FolderOpen, Lock, RefreshCw, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ResizeHandle } from "@/components/ui/ResizeHandle";
import { api, errText, sessionUrl } from "@/lib/api";
import { cn } from "@/lib/utils";

type TreeEntry = {
  name: string;
  path: string;
  kind: "dir" | "file";
  masked: boolean;
  size?: number;
};

type FileView = {
  path: string;
  masked: boolean;
  binary: boolean;
  truncated: boolean;
  size: number;
  content: string | null;
  message?: string;
};

function TreeBranch({
  dir,
  depth,
  dirs,
  expanded,
  loadingDirs,
  selected,
  onFolder,
  onFile,
}: {
  dir: string;
  depth: number;
  dirs: Record<string, TreeEntry[]>;
  expanded: Record<string, boolean>;
  loadingDirs: Record<string, boolean>;
  selected: string | null;
  onFolder: (entry: TreeEntry) => void;
  onFile: (entry: TreeEntry) => void;
}) {
  const entries = dirs[dir] ?? [];
  return (
    <ul role={depth === 0 ? "tree" : "group"} aria-label={depth === 0 ? "Project files" : dir} className="space-y-0.5">
      {entries.map((entry) => {
        const isDir = entry.kind === "dir";
        const isOpen = Boolean(expanded[entry.path]);
        const isPicked = selected === entry.path;
        return (
          <li key={entry.path} role="treeitem" aria-expanded={isDir ? isOpen : undefined} aria-selected={isPicked}>
            <button
              type="button"
              onClick={() => (isDir ? onFolder(entry) : onFile(entry))}
              style={{ paddingLeft: 10 + depth * 14 }}
              className={cn(
                "row min-h-8 pr-2 text-meta",
                isPicked ? "bg-track text-ink font-medium" : "text-ink",
              )}
            >
              {isDir ? (
                <>
                  {isOpen ? <ChevronDown className="size-3.5 shrink-0 text-icon" aria-hidden="true" /> : <ChevronRight className="size-3.5 shrink-0 text-icon" aria-hidden="true" />}
                  {entry.masked ? <Lock className="size-3.5 shrink-0 text-icon" aria-hidden="true" /> : isOpen ? <FolderOpen className="size-4 shrink-0 text-icon" aria-hidden="true" /> : <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />}
                </>
              ) : (
                <>
                  <span className="w-3.5 shrink-0" aria-hidden="true" />
                  {entry.masked ? <Lock className="size-3.5 shrink-0 text-icon" aria-hidden="true" /> : <FileText className="size-4 shrink-0 text-icon" aria-hidden="true" />}
                </>
              )}
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{entry.name}</span>
              {entry.masked && <Badge tone="quiet" className="h-4.5 px-1.5">Hidden</Badge>}
            </button>
            {isDir && isOpen && !entry.masked && (
              loadingDirs[entry.path]
                ? <p style={{ paddingLeft: 28 + depth * 14 }} className="py-1 text-xs text-ink-3">Loading…</p>
                : <TreeBranch dir={entry.path} depth={depth + 1} dirs={dirs} expanded={expanded} loadingDirs={loadingDirs} selected={selected} onFolder={onFolder} onFile={onFile} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function FileDrawer({ sessionId }: { sessionId: string }) {
  const [dirs, setDirs] = useState<Record<string, TreeEntry[]>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loadingDirs, setLoadingDirs] = useState<Record<string, boolean>>({});
  const [loadingRoot, setLoadingRoot] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [file, setFile] = useState<FileView | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [error, setError] = useState("");

  const loadDir = useCallback(async (dir: string) => {
    setLoadingDirs((cur) => ({ ...cur, [dir]: true }));
    try {
      const qs = dir ? "?dir=" + encodeURIComponent(dir) : "";
      const res = await api<{ entries?: TreeEntry[] }>(sessionUrl(sessionId, "files/tree") + qs);
      setDirs((cur) => ({ ...cur, [dir]: Array.isArray(res.entries) ? res.entries : [] }));
      setError("");
    } catch (e) {
      setError(errText(e));
    } finally {
      setLoadingDirs((cur) => ({ ...cur, [dir]: false }));
      if (!dir) setLoadingRoot(false);
    }
  }, [sessionId]);

  useEffect(() => {
    setDirs({});
    setExpanded({});
    setSelected(null);
    setFile(null);
    setError("");
    setLoadingRoot(true);
    void loadDir("");
  }, [sessionId, loadDir]);

  const onFolder = (entry: TreeEntry) => {
    if (entry.masked) {
      setSelected(entry.path);
      setFile({ path: entry.path, masked: true, binary: false, truncated: false, size: 0, content: null, message: "Hidden to protect secrets and keys." });
      return;
    }
    const nextOpen = !expanded[entry.path];
    setExpanded((cur) => ({ ...cur, [entry.path]: nextOpen }));
    if (nextOpen && !dirs[entry.path]) void loadDir(entry.path);
  };

  const onFile = async (entry: TreeEntry) => {
    setSelected(entry.path);
    if (entry.masked) {
      setFile({ path: entry.path, masked: true, binary: false, truncated: false, size: 0, content: null, message: "Hidden to protect secrets and keys." });
      return;
    }
    setLoadingFile(true);
    setError("");
    try {
      const res = await api<FileView>(sessionUrl(sessionId, "files/read") + "?path=" + encodeURIComponent(entry.path));
      setFile(res);
    } catch (e) {
      setFile(null);
      setError(errText(e));
    } finally {
      setLoadingFile(false);
    }
  };

  const lines = file?.content !== null && file?.content !== undefined ? file.content.split("\n") : [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-3 py-2">
        <p className="text-meta text-ink-2">This project's files, to look at</p>
        <Button variant="ghost" size="icon" aria-label="Refresh files" onClick={() => { setDirs({}); setExpanded({}); void loadDir(""); }}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      {error && <p role="alert" className="border-b border-hairline bg-bad-soft px-3 py-2 text-xs text-bad">{error}</p>}
      <div className={cn("column-tree flex min-h-0 flex-col", file || loadingFile ? "h-(--size-tree,42%) max-h-[80%] shrink-0 border-b border-hairline" : "flex-1")}>
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-2">
        {loadingRoot ? (
          <p className="px-2.5 py-2 text-meta text-ink-2">Loading files…</p>
        ) : (dirs[""]?.length ?? 0) === 0 ? (
          <p className="px-2.5 py-2 text-meta text-ink-2">No files in this folder yet.</p>
        ) : (
          <TreeBranch dir="" depth={0} dirs={dirs} expanded={expanded} loadingDirs={loadingDirs} selected={selected} onFolder={onFolder} onFile={(e) => void onFile(e)} />
        )}
        </div>
        {(file || loadingFile) && <ResizeHandle name="tree" label="Resize the file list" edge="bottom" min={96} max={900} />}
      </div>
      {(file || loadingFile) && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center gap-2 border-b border-hairline px-3 py-1.5">
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink-2">{selected}</span>
            <Button variant="ghost" size="icon" aria-label="Close file viewer" onClick={() => { setSelected(null); setFile(null); }}>
              <X className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          {loadingFile ? (
            <p className="p-3 text-meta text-ink-2">Reading file…</p>
          ) : file?.masked ? (
            <div className="m-3 flex items-start gap-2.5 rounded-control border border-hairline bg-board p-3 text-meta text-ink-2">
              <Lock className="mt-0.5 size-4 shrink-0 text-icon" aria-hidden="true" />
              <p>{file.message || "This file is hidden to protect secrets and keys."}</p>
            </div>
          ) : file?.binary ? (
            <p className="p-3 text-meta text-ink-2">Binary file preview is not shown.</p>
          ) : (
            <>
              <pre tabIndex={0} aria-label={"Contents of " + (selected || "file")} className="min-h-0 flex-1 overflow-auto bg-board p-3 font-mono text-xs leading-5 text-ink">
                {lines.map((line, i) => (
                  <div key={i} className="flex gap-3">
                    <span className="w-8 shrink-0 select-none text-right text-ink-2 tabular-nums">{i + 1}</span>
                    <span className="min-w-0 whitespace-pre">{line}</span>
                  </div>
                ))}
              </pre>
              {file?.truncated && <p className="shrink-0 border-t border-hairline px-3 py-1.5 text-xs text-ink-2">Showing the first 256 KB of this file.</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
