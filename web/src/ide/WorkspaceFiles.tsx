import { useCallback, useEffect, useRef, useState } from "react";
import type { Slots } from "@/chrome/FocusSheet";
import { api } from "@/lib/api";
import { maskHome } from "@/lib/format";
import type { FileList, FileRead, SearchResult } from "@/lib/workspaceFiles";
import { WorkspaceFilePreview } from "./WorkspaceFilePreview";
import { WorkspaceFilesBrowser } from "./WorkspaceFilesBrowser";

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
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const dirReqRef = useRef(0);
  const fileReqRef = useRef(0);
  const searchReqRef = useRef(0);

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
    searchReqRef.current += 1;
    setLoading(false);
    setError(null);
    setListing(null);
    setDir("");
    setFile(null);
    setFileLoading(false);
    setFileError(null);
    setQuery("");
    setSearch(null);
    setSearching(false);
    setSearchError(null);
    void loadDir("");
  }, [loadDir, projectId]);

  useEffect(() => {
    const q = query.trim();
    const req = ++searchReqRef.current;
    if (q.length < 2) {
      setSearch(null);
      setSearching(false);
      setSearchError(null);
      return;
    }
    setSearch(null);
    setSearching(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      void api<SearchResult>("/api/projects/" + encodeURIComponent(projectId) + "/search?q=" + encodeURIComponent(q))
        .then((data) => {
          if (req !== searchReqRef.current) return;
          setSearch(data);
        })
        .catch((e) => {
          if (req !== searchReqRef.current) return;
          setSearchError(String((e as Error).message || e));
        })
        .finally(() => {
          if (req === searchReqRef.current) setSearching(false);
        });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, projectId]);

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
        <WorkspaceFilePreview file={file} onBack={() => setFile(null)} />
      ) : (
        <WorkspaceFilesBrowser
          listing={listing}
          loading={loading}
          error={error}
          fileError={fileError}
          fileLoading={fileLoading}
          query={query}
          onQueryChange={setQuery}
          onClearSearch={() => setQuery("")}
          search={search}
          searching={searching}
          searchError={searchError}
          dir={dir}
          entries={entries}
          loadDir={loadDir}
          openFile={openFile}
        />
      )}
    </div>
  );
}
