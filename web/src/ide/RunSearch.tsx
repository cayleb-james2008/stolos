import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Slots } from "@/chrome/FocusSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { searchTranscript } from "@/lib/search";

type RunSearchHit = {
  sessionId: string;
  projectId: string;
  sessionTitle: string;
  seq: number;
  kind: string;
  snippet: string;
  at: number;
};

type RunSearchResponse = {
  query: string;
  results: RunSearchHit[];
  truncated: boolean;
  sessionsScanned: number;
  eventsScanned: number;
};

export function RunSearch({
  slots,
  transcript,
  title,
  projects = [],
  onOpenSession,
}: {
  slots: Slots;
  transcript: TranscriptState;
  title: string;
  projects?: Array<{ id: string; name: string }>;
  onOpenSession?: (id: string) => void;
}) {
  const S = slots;
  const [mode, setMode] = useState<"run" | "all">("run");
  const [query, setQuery] = useState("");
  const [allHits, setAllHits] = useState<RunSearchResponse | null>(null);
  const [allLoading, setAllLoading] = useState(false);
  const [allError, setAllError] = useState<string | null>(null);
  const matches = useMemo(() => searchTranscript(transcript, query), [transcript, query]);
  const hasQuery = query.trim().length > 0;

  useEffect(() => {
    if (mode !== "all" || !hasQuery) {
      setAllHits(null);
      setAllLoading(false);
      setAllError(null);
      return;
    }
    let active = true;
    setAllLoading(true);
    setAllError(null);
    const timer = window.setTimeout(() => {
      api<RunSearchResponse>("/api/search/runs?q=" + encodeURIComponent(query.trim()))
        .then((r) => {
          if (!active) return;
          setAllHits(r);
          setAllLoading(false);
        })
        .catch((e) => {
          if (!active) return;
          setAllHits(null);
          setAllError(e instanceof Error ? e.message : String(e));
          setAllLoading(false);
        });
    }, 160);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [mode, query, hasQuery]);

  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, { title: string; projectId: string; items: RunSearchHit[] }>();
    for (const hit of allHits?.results || []) {
      let group = map.get(hit.sessionId);
      if (!group) {
        group = { title: hit.sessionTitle, projectId: hit.projectId, items: [] };
        map.set(hit.sessionId, group);
        order.push(hit.sessionId);
      }
      group.items.push(hit);
    }
    return order.map((id) => map.get(id)!);
  }, [allHits]);

  const openHit = (hit: RunSearchHit) => {
    slots.dismiss?.();
    onOpenSession?.(hit.sessionId);
  };

  return (
    <div className="max-h-[min(80dvh,720px)] overflow-y-auto p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <S.Title className="text-title font-semibold leading-7 text-ink">Search run</S.Title>
          <S.Sub className="mt-1 block truncate text-sm text-ink-2">{title}</S.Sub>
        </div>
        <S.Close />
      </div>
      <S.Desc className="mt-2 block text-xs leading-5 text-ink-3">
        {mode === "run"
          ? "Search messages, notices, plans, tool output and proofs in this run."
          : "Search messages, plans, tool output and proofs across your runs."}
      </S.Desc>
      <div className="mt-3">
        <div className="inline-flex items-center gap-0.5 rounded-full border border-hairline bg-track/40 p-0.5" role="group" aria-label="Search scope">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={mode === "run"}
            onClick={() => setMode("run")}
            className={"h-6 rounded-full px-3 text-xs " + (mode === "run" ? "bg-surface text-ink shadow-none" : "text-ink-3")}
          >
            This run
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={mode === "all"}
            onClick={() => setMode("all")}
            className={"h-6 rounded-full px-3 text-xs " + (mode === "all" ? "bg-surface text-ink shadow-none" : "text-ink-3")}
          >
            All runs
          </Button>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-lg border border-hairline bg-track/40 px-2.5">
        <Search className="size-4 shrink-0 text-icon" aria-hidden="true" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={mode === "run" ? "Find text in this run" : "Find text in all runs"}
          aria-label={mode === "run" ? "Search this run" : "Search all runs"}
          autoFocus
          className="h-9 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
        />
      </div>
      {!hasQuery ? (
        <p className="mt-3 text-sm leading-5 text-ink-2">
          {mode === "run"
            ? "Type a word or phrase to search the whole run, including collapsed tool output."
            : "Type a word or phrase to search every run's title, messages, tool output and proofs."}
        </p>
      ) : mode === "run" ? (
        matches.length === 0 ? (
          <p className="mt-3 text-sm leading-5 text-ink-2">No matches for “{query.trim()}” in this run.</p>
        ) : (
          <>
            <p className="mt-3 text-xs leading-5 text-ink-3">
              {matches.length} {matches.length === 1 ? "match" : "matches"}
              {matches.length >= 120 ? " (first 120 shown)" : ""}
            </p>
            <ul className="mt-2 space-y-1.5">
              {matches.map((m) => (
                <li key={m.id} className="rounded-lg border border-hairline bg-surface px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-ink-3">{m.kind}</span>
                  </div>
                  <p className="mt-1 break-words text-sm leading-5 text-ink-2">{m.snippet}</p>
                </li>
              ))}
            </ul>
          </>
        )
      ) : allLoading ? (
        <p role="status" className="mt-3 text-sm leading-5 text-ink-2">
          Searching all runs…
        </p>
      ) : allError ? (
        <p role="alert" className="mt-3 text-sm leading-5 text-ink-2">
          Could not search all runs: {allError}
        </p>
      ) : allHits && allHits.results.length === 0 ? (
        <p className="mt-3 text-sm leading-5 text-ink-2">No matches for “{query.trim()}” in any run.</p>
      ) : allHits ? (
        <>
          <p className="mt-3 text-xs leading-5 text-ink-3">
            {allHits.results.length} {allHits.results.length === 1 ? "match" : "matches"} across {allHits.sessionsScanned}{" "}
            {allHits.sessionsScanned === 1 ? "run" : "runs"}
            {allHits.truncated ? " (first results shown)" : ""}
          </p>
          <ul className="mt-2 space-y-3">
            {groups.map((group) => {
              const projectName = projects.find((p) => p.id === group.projectId)?.name;
              return (
                <li key={group.title + ":" + group.items[0].sessionId}>
                  <div className="kairos-label mb-1 flex items-center justify-between gap-2">
                    <span className="truncate">{group.title}</span>
                    {projectName ? <span className="shrink-0 normal-case tracking-normal text-ink-3">{projectName}</span> : null}
                  </div>
                  <ul className="space-y-1.5">
                    {group.items.map((hit, index) => (
                      <li key={hit.sessionId + ":" + hit.seq + ":" + hit.kind + ":" + index}>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => openHit(hit)}
                          aria-label={"Open " + hit.sessionTitle + " " + hit.kind + " result"}
                          className="h-auto w-full justify-start whitespace-normal rounded-lg border border-hairline bg-surface px-3 py-2 text-left text-sm font-normal leading-5 text-ink-2 hover:bg-track hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                        >
                          <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                            <span className="font-mono text-xs text-ink-3">{hit.kind}</span>
                            <span className="break-words text-sm leading-5 text-ink-2">{hit.snippet}</span>
                          </span>
                        </Button>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}
