// Ctrl+K: one box that finds a run by its title or by what was said in it, a project, or an action.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { FolderClosed, MessageSquare, Plus, Search as SearchIcon, type LucideIcon } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { arrowTo, OptionList, type Option } from "@/components/ui/OptionList";
import { api } from "@/lib/api";
import { runTitle, timeAgo } from "@/lib/format";
import type { Find } from "@/app/useFind";
import type { ProjectRec, SessionRec } from "@/lib/types";
import { searchWords } from "../../../shared/search-text.ts";

/** `note` is the key that does the same. */
export type Command = { id: string; icon?: LucideIcon; label: string; note?: string; run: () => void };
type Entry = Command & Option & { group: "Actions" | "Projects" | "Runs" | "Said in runs" };
type Hit = { sessionId: string; sessionTitle: string; seq: number; kind: string; snippet: string; at?: number; message?: string };

// Reasoning is never shown on this screen, so it is not offered as a match either.
const WHO: Record<string, string> = { Fleet: "Stolos", You: "You", Steer: "You", Proof: "Result", Plan: "Plan", Tool: "Step", Notice: "Notice" };

/** Where a hit stands in its run. Steps, plans and results have no row with these words in it. */
const placeOf = (h: Hit, text: string): Omit<Find, "run"> | undefined =>
  h.message ? { message: h.message, text } : WHO[h.kind] === "You" ? { seq: h.seq, text } : h.kind === "Fleet" || h.kind === "Notice" ? { text } : undefined;

/** Who said it, in which run and when. A run named by these very words is not named again. */
function whereSaid(h: Hit): string {
  const name = runTitle(h.sessionTitle), begins = name.replace(/…$/, "").slice(0, 40).toLowerCase();
  return [WHO[h.kind]!, h.snippet.toLowerCase().startsWith(begins) ? "" : name, h.at ? timeAgo(h.at) : ""].filter(Boolean).join(" · ");
}

/** What was said in runs, asked of the server a moment after he stops typing. `waiting` until it has answered. */
function useSaid(query: string): { hits: Hit[]; waiting: boolean } {
  const [got, setGot] = useState<{ query: string; hits: Hit[] }>({ query: "", hits: [] });
  useEffect(() => {
    if (query.length < 2) return;
    let gone = false;
    const give = (hits: Hit[]) => !gone && setGot({ query, hits });
    const timer = setTimeout(() => {
      api<{ results: Hit[] }>("/api/search/runs?limit=30&q=" + encodeURIComponent(query))
        .then((r) => give(r.results.filter((h) => Object.hasOwn(WHO, h.kind))))
        .catch(() => give([]));
    }, 150);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query]);
  const answered = got.query === query;
  return { hits: answered ? got.hits : [], waiting: query.length >= 2 && !answered };
}

function Search({ sessions, projects, commands, onRun, onProject, onNewRun, onClose }: Props & { onClose: () => void }) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const query = text.trim().toLowerCase();
  const { hits: said, waiting } = useSaid(query);
  // Enter before there was anything to open: the first that comes is opened, unless he types on or leaves.
  const [early, setEarly] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const words = searchWords(query);
  const exact = (s: string) => s.toLowerCase().includes(query);
  const match = (s: string) => exact(s) || (words.length > 1 && words.every((word) => s.toLowerCase().includes(word)));
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? "";

  const newest = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  const runs: Entry[] = newest
    .filter((s) => match(runTitle(s.title)))
    .sort((a, b) => Number(exact(runTitle(b.title))) - Number(exact(runTitle(a.title))))
    .slice(0, query ? 8 : 5)
    .map((s) => ({ id: "run-" + s.id, group: "Runs", icon: MessageSquare, label: runTitle(s.title), note: nameOf(s.projectId) + " · " + timeAgo(s.updatedAt), run: () => onRun(s.id) }));
  const entries: Entry[] = [
    ...(query ? runs : []),
    ...commands.filter((c) => match(c.label)).map((c) => ({ ...c, group: "Actions" as const })),
    ...(query ? [] : runs),
    ...(query ? projects : []).flatMap((p): Entry[] => {
      const start = "New run in " + p.name;
      const named = match(p.name);
      return [
        ...(named ? [{ id: "project-" + p.id, group: "Projects" as const, icon: FolderClosed, label: p.name, run: () => onProject(p.id) }] : []),
        ...(named || start.toLowerCase().startsWith(query) ? [{ id: "new-run-" + p.id, group: "Projects" as const, icon: Plus, label: start, run: () => onNewRun(p.id) }] : []),
      ];
    }),
    ...said
      .filter((h) => byId.has(h.sessionId))
      .map((h) => ({ id: "said-" + h.sessionId + "-" + h.seq, group: "Said in runs" as const, label: h.snippet.replace(/\*\*|`+/g, ""), found: query, under: whereSaid(h), run: () => onRun(h.sessionId, placeOf(h, query)) })),
  ];
  const picked = Math.min(at, Math.max(0, entries.length - 1));

  const pick = (e: Entry) => {
    onClose();
    e.run();
  };
  useEffect(() => {
    if (early !== query || (waiting && !entries.length) || !field.current?.closest("dialog")?.open) return;
    setEarly(null);
    if (entries[0]) pick(entries[0]);
  }, [early, query, waiting, entries.length]);
  const onKeyDown = (e: KeyboardEvent) => {
    const next = arrowTo(e, "palette", picked, entries.length);
    if (next !== null) {
      setAt(next);
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (entries[picked]) pick(entries[picked]);
      else if (waiting) setEarly(query);
    }
  };

  return (
    <>
      <label className="flex h-13 shrink-0 items-center gap-3 border-b border-hairline px-5">
        <SearchIcon className="size-4 shrink-0 text-icon" aria-hidden="true" />
        <input
        ref={field}
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="palette"
        aria-activedescendant={entries.length ? "palette-" + picked : undefined}
        aria-label="Search runs, projects and actions"
        placeholder="Search runs, projects and actions"
        value={text}
        onChange={(e) => { setText(e.target.value); setAt(0); setEarly(null); }}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 bg-transparent text-[15px] outline-none pointer-coarse:text-base"
        />
      </label>
      <OptionList id="palette" label="Matches" options={entries} picked={picked} onMark={setAt} onPick={pick} className="max-h-[50dvh]" />
      {!entries.length && !waiting && <p className="px-5 pb-5 text-ink-2">Nothing matches in names or in what you said.</p>}
    </>
  );
}

type Props = {
  sessions: SessionRec[];
  projects: ProjectRec[];
  commands: Command[];
  /** With where to look in it, when it was found by something said there. */
  onRun: (id: string, find?: Omit<Find, "run">) => void;
  onProject: (id: string) => void;
  /** Starts a run in a project, wherever it stands in the run list. */
  onNewRun: (projectId: string) => void;
};

export function Palette({ open, onClose, ...props }: Props & { open: boolean; onClose: () => void }) {
  // Every opening starts with an empty field, also one that follows before the last one is gone.
  const [seen, setSeen] = useState({ open, round: 0 });
  if (seen.open !== open) setSeen({ open, round: seen.round + (open ? 1 : 0) });
  return (
    <Dialog open={open} onClose={onClose} label="Search" width={600} instant>
      <Search key={seen.round} {...props} onClose={onClose} />
    </Dialog>
  );
}
