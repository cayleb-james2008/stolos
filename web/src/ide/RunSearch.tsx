import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { Slots } from "@/chrome/FocusSheet";
import { Input } from "@/components/ui/input";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { searchTranscript } from "@/lib/search";

export function RunSearch({
  slots,
  transcript,
  title,
}: {
  slots: Slots;
  transcript: TranscriptState;
  title: string;
}) {
  const S = slots;
  const [query, setQuery] = useState("");
  const matches = useMemo(() => searchTranscript(transcript, query), [transcript, query]);
  const hasQuery = query.trim().length > 0;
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
        Search messages, notices, plans, tool output and proofs in this run.
      </S.Desc>
      <div className="mt-3 flex items-center gap-2 rounded-lg border border-hairline bg-track/40 px-2.5">
        <Search className="size-4 shrink-0 text-icon" aria-hidden="true" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find text in this run"
          aria-label="Search this run"
          autoFocus
          className="h-9 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
        />
      </div>
      {!hasQuery ? (
        <p className="mt-3 text-sm leading-5 text-ink-2">Type a word or phrase to search the whole run, including collapsed tool output.</p>
      ) : matches.length === 0 ? (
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
      )}
    </div>
  );
}
