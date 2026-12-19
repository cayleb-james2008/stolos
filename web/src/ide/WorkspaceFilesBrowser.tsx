import { ArrowUp, FileText, Folder, Loader2, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fmtBytes } from "@/lib/format";
import type { Entry, FileList, SearchResult } from "@/lib/workspaceFiles";

export function WorkspaceFilesBrowser({
  listing,
  loading,
  error,
  fileError,
  fileLoading,
  query,
  onQueryChange,
  onClearSearch,
  search,
  searching,
  searchError,
  dir,
  entries,
  loadDir,
  openFile,
}: {
  listing: FileList | null;
  loading: boolean;
  error: string | null;
  fileError: string | null;
  fileLoading: boolean;
  query: string;
  onQueryChange: (value: string) => void;
  onClearSearch: () => void;
  search: SearchResult | null;
  searching: boolean;
  searchError: string | null;
  dir: string;
  entries: Entry[];
  loadDir: (rel: string) => void | Promise<void>;
  openFile: (rel: string) => void | Promise<void>;
}) {
  return (
    <div className="mt-4">
      <div className="flex items-center gap-2 rounded-lg border border-hairline bg-track/40 px-2.5">
            <Search className="size-4 shrink-0 text-icon" aria-hidden="true" />
            <Input
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Search file contents"
              aria-label="Search workspace files"
              className="h-9 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
            />
            {query ? (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Clear search"
                onClick={onClearSearch}
                className="text-ink-3"
              >
                <X className="size-3.5" aria-hidden="true" />
              </Button>
            ) : null}
          </div>

          {query.trim() ? (
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="min-w-0 flex-1 truncate text-xs leading-5 text-ink-3">
                {query.trim().length < 2
                  ? "Type at least 2 characters to search file contents."
                  : search
                    ? search.results.length + (search.results.length === 1 ? " match" : " matches") + " in " + search.scanned + " files"
                    : "Searching file contents"}
              </span>
              {search?.truncated ? <span className="shrink-0 text-xs text-ink-3">Narrow the search for more</span> : null}
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-2">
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
          )}

          <div className="mt-2 h-[280px] overflow-y-auto rounded-lg border border-hairline bg-track/40 p-1">
            {query.trim() ? (
              query.trim().length < 2 ? (
                <p className="px-2 py-2 text-sm leading-5 text-ink-2">
                  Hidden files, key files and common build folders are skipped.
                </p>
              ) : searching && !search ? (
                <div className="flex items-center gap-2 px-2 py-2 text-sm leading-5 text-ink-2">
                  <Loader2 className="size-4 animate-spin text-icon motion-reduce:animate-none" aria-hidden="true" />
                  Searching files
                </div>
              ) : searchError && !search ? (
                <p role="alert" className="px-2 py-2 text-sm leading-5 text-destructive-foreground">
                  {searchError}
                </p>
              ) : search && search.results.length === 0 ? (
                <p className="px-2 py-2 text-sm leading-5 text-ink-2">
                  No files contain “{query.trim()}”.
                </p>
              ) : (
                <ul className="space-y-0.5">
                  {(search?.results || []).map((m, i) => (
                    <li key={m.path + ":" + m.line + ":" + i}>
                      <Button
                        variant="ghost"
                        onClick={() => void openFile(m.path)}
                        disabled={fileLoading}
                        className="h-auto min-h-8 w-full justify-start gap-2 whitespace-normal rounded-md px-2 py-1.5 text-left text-sm font-normal text-ink-2"
                      >
                        <Search className="size-3.5 shrink-0 text-icon" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-mono text-xs leading-5 text-ink-2">
                            {m.path}:{m.line}
                          </span>
                          <span className="block truncate text-xs leading-5 text-ink-3">{m.text || "(blank line)"}</span>
                        </span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )
            ) : loading && !listing ? (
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
          {error && (listing || query.trim()) ? (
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
  );
}
