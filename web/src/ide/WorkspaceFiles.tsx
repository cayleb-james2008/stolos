import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, FileText, Folder, Loader2, RefreshCw } from "lucide-react";
import type { Slots } from "@/chrome/FocusSheet";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmtBytes, maskHome } from "@/lib/format";

type Entry = { name: string; path: string; kind: "dir" | "file"; size?: number };
type FileList = { path: string; name: string; parent: string | null; entries: Entry[]; truncated: boolean };
type FileRead = { path: string; size: number; binary: boolean; truncated: boolean; content: string | null };

export function WorkspaceFiles({
  slots,
  projectId,
  projectName,
  projectPath,
  home,
}: {
  slots: Slots;
  projectId: string;
  projectName: string;
  projectPath: string;
  home?: string;
}) {
  const S = slots;
  const [dir, setDir] = useState("");
  const [listing, setListing] = useState<FileList | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<{ path: string; data: FileRead } | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const dirReqRef = useRef(0);
  const fileReqRef = useRef(0);

  const loadDir = useCallback(
    async (rel: string) => {
      const req = ++dirReqRef.current;
      fileReqRef.current += 1;
      setLoading(true);
      setError(null);
      setFileError(null);
      setFile(null);
      setFileLoading(false);
      try {
        const data = await api<FileList>(
          "/api/projects/" + encodeURIComponent(projectId) + "/files?path=" + encodeURIComponent(rel),
        );
        if (req !== dirReqRef.current) return;
        setListing(data);
        setDir(data.path);
      } catch (e) {
        if (req !== dirReqRef.current) return;
        setError(String((e as Error).message || e));
      } finally {
        if (req === dirReqRef.current) setLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    dirReqRef.current += 1;
    fileReqRef.current += 1;
    setLoading(false);
    setError(null);
    setListing(null);
    setDir("");
    setFile(null);
    setFileLoading(false);
    setFileError(null);
    void loadDir("");
  }, [loadDir, projectId]);

  const openFile = async (rel: string) => {
    const req = ++fileReqRef.current;
    setFileLoading(true);
    setFileError(null);
    setError(null);
    try {
      const data = await api<FileRead>(
        "/api/projects/" + encodeURIComponent(projectId) + "/file?path=" + encodeURIComponent(rel),
      );
      if (req !== fileReqRef.current) return;
      setFile({ path: rel, data });
    } catch (e) {
      if (req !== fileReqRef.current) return;
      setFileError(String((e as Error).message || e));
    } finally {
      if (req === fileReqRef.current) setFileLoading(false);
    }
  };

  const entries = listing?.entries || [];

  return (
    <div className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <S.Title className="text-title font-semibold leading-7 text-ink">Workspace files</S.Title>
          <S.Sub className="mt-1 block truncate text-sm text-ink-2">
            {projectName} / {maskHome(projectPath, home)}
          </S.Sub>
        </div>
        <S.Close />
      </div>
      <S.Desc className="mt-2 block text-xs leading-5 text-ink-3">
        Read-only view of the workspace folder. Files change only through edits you approve.
      </S.Desc>

      {file ? (
        <div className="mt-4">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="xs" onClick={() => setFile(null)} className="-ml-2 text-ink-2">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Files
            </Button>
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink-2" title={file.path}>
              {file.path}
            </span>
            <span className="shrink-0 font-mono text-xs text-ink-3">{fmtBytes(file.data.size)}</span>
          </div>
          {file.data.binary ? (
            <p className="mt-3 rounded-lg border border-hairline bg-track p-3 text-sm leading-5 text-ink-2">
              Binary file. No text preview is available.
            </p>
          ) : (
            <div className="mt-2 overflow-hidden rounded-lg border border-hairline bg-[var(--code-bg)]">
              {file.data.truncated ? (
                <div className="border-b border-hairline px-3 py-1.5 text-xs leading-5 text-ink-3">
                  Large file. Showing the first part of {fmtBytes(file.data.size)}.
                </div>
              ) : null}
              <pre className="max-h-[360px] overflow-auto whitespace-pre p-3 font-mono text-xs leading-5 text-ink">
                {file.data.content ? file.data.content : "(empty file)"}
              </pre>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4">
          <div className="flex items-center gap-2">
            {listing && listing.parent !== null ? (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => void loadDir(listing.parent || "")}
                disabled={loading}
                className="text-ink-2"
              >
                <ArrowUp className="size-3.5" aria-hidden="true" />
                Up
              </Button>
            ) : null}
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink-2" title={"/" + dir}>
              /{dir}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => void loadDir(dir)}
              disabled={loading}
              aria-label="Refresh folder"
              title="Refresh folder"
              className="text-ink-3"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
            </Button>
          </div>

          <div className="mt-2 h-[280px] overflow-y-auto rounded-lg border border-hairline bg-track/40 p-1">
            {loading && !listing ? (
              <div className="flex items-center gap-2 px-2 py-2 text-sm leading-5 text-ink-2">
                <Loader2 className="size-4 animate-spin text-icon motion-reduce:animate-none" aria-hidden="true" />
                Reading files
              </div>
            ) : error && !listing ? (
              <p role="alert" className="px-2 py-2 text-sm leading-5 text-destructive-foreground">
                {error}
              </p>
            ) : entries.length === 0 ? (
              <p className="px-2 py-2 text-sm leading-5 text-ink-2">This folder is empty.</p>
            ) : (
              <ul className="space-y-0.5">
                {entries.map((e) => (
                  <li key={e.path}>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        if (e.kind === "dir") void loadDir(e.path);
                        else void openFile(e.path);
                      }}
                      disabled={loading || fileLoading}
                      className="h-8 w-full justify-start gap-2 rounded-md px-2 text-sm font-normal text-ink-2"
                    >
                      {e.kind === "dir" ? (
                        <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />
                      ) : (
                        <FileText className="size-4 shrink-0 text-icon" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1 truncate text-left">{e.name}</span>
                      {e.kind === "file" ? <span className="shrink-0 font-mono text-xs text-ink-3">{fmtBytes(e.size)}</span> : null}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {loading && listing ? (
            <p className="mt-2 flex items-center gap-2 text-xs leading-5 text-ink-3">
              <Loader2 className="size-3.5 animate-spin text-icon motion-reduce:animate-none" aria-hidden="true" />
              Reading folder
            </p>
          ) : null}
          {fileLoading ? (
            <p className="mt-2 flex items-center gap-2 text-xs leading-5 text-ink-3">
              <Loader2 className="size-3.5 animate-spin text-icon motion-reduce:animate-none" aria-hidden="true" />
              Reading file
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="mt-2 text-xs leading-5 text-destructive-foreground">
              {error}
            </p>
          ) : null}
          {fileError ? (
            <p role="alert" className="mt-2 text-xs leading-5 text-destructive-foreground">
              {fileError}
            </p>
          ) : null}
          {listing?.truncated ? (
            <p className="mt-2 text-xs leading-5 text-ink-3">This folder has more files than the list shows.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
