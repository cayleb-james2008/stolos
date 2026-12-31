// Ctrl+K: one box that finds a run by its title or by what was said in it, a project, or an action.
import { useEffect, useState, type KeyboardEvent } from "react";
import { FolderClosed, MessageSquare, Search as SearchIcon, type LucideIcon } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { arrowTo, OptionList, type Option } from "@/components/ui/OptionList";
import { api } from "@/lib/api";
import { runTitle, timeAgo } from "@/lib/format";
import type { ProjectRec, SessionRec } from "@/lib/types";

/** `note` is the key that does the same. */
export type Command = { id: string; icon?: LucideIcon; label: string; note?: string; run: () => void };
type Entry = Command & Option & { group: "Actions" | "Projects" | "Runs" | "Said in runs" };
type Hit = { sessionId: string; sessionTitle: string; seq: number; kind: string; snippet: string };

// Reasoning is never shown on this screen, so it is not offered as a match either.
const WHO: Record<string, string> = { Fleet: "Stolos", You: "You", Steer: "You", Proof: "Result", Plan: "Plan", Tool: "Step", Notice: "Notice" };

/** What was said in runs, asked of the server a moment after he stops typing. */
function useSaid(query: string): Hit[] {
  const [hits, setHits] = useState<Hit[]>([]);
  useEffect(() => {
    setHits([]);
    if (query.length < 2) return;
    let gone = false;
    const timer = setTimeout(() => {
      api<{ results: Hit[] }>("/api/search/runs?limit=30&q=" + encodeURIComponent(query))
        .then((r) => !gone && setHits(r.results.filter((h) => Object.hasOwn(WHO, h.kind))))
        .catch(() => {});
    }, 150);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [query]);
  return hits;
}

function Search({ sessions, projects, commands, onRun, onProject, onClose }: Props & { onClose: () => void }) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const query = text.trim().toLowerCase();
  const said = useSaid(query);
  const match = (s: string) => s.toLowerCase().includes(query);
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? "";

  const newest = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  const runs: Entry[] = newest
    .filter((s) => match(runTitle(s.title)))
    .slice(0, query ? 8 : 5)
    .map((s) => ({ id: "run-" + s.id, group: "Runs", icon: MessageSquare, label: runTitle(s.title), note: nameOf(s.projectId) + " · " + timeAgo(s.updatedAt), run: () => onRun(s.id) }));
  const entries: Entry[] = [
    ...(query ? runs : []),
    ...commands.filter((c) => match(c.label)).map((c) => ({ ...c, group: "Actions" as const })),
    ...(query ? [] : runs),
    ...projects.filter((p) => query && match(p.name)).map((p) => ({ id: "project-" + p.id, group: "Projects" as const, icon: FolderClosed, label: p.name, run: () => onProject(p.id) })),
    ...said
      .filter((h) => byId.has(h.sessionId))
      .map((h) => ({ id: "said-" + h.sessionId + "-" + h.seq, group: "Said in runs" as const, label: h.snippet, note: WHO[h.kind] + " · " + runTitle(h.sessionTitle), run: () => onRun(h.sessionId) })),
  ];
  const picked = Math.min(at, Math.max(0, entries.length - 1));

  const pick = (e: Entry) => {
    onClose();
    e.run();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const next = arrowTo(e, "palette", picked, entries.length);
    if (next !== null) {
      setAt(next);
    } else if (e.key === "Enter" && entries[picked] && !e.nativeEvent.isComposing) {
      e.preventDefault();
      pick(entries[picked]);
    }
  };

  return (
    <>
      <label className="flex h-13 shrink-0 items-center gap-3 border-b border-hairline px-5">
        <SearchIcon className="size-4 shrink-0 text-icon" aria-hidden="true" />
        <input
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="palette"
        aria-activedescendant={entries.length ? "palette-" + picked : undefined}
        aria-label="Search runs, projects and actions"
        placeholder="Search runs, projects and actions"
        value={text}
        onChange={(e) => { setText(e.target.value); setAt(0); }}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 bg-transparent text-[15px] outline-none pointer-coarse:text-base"
        />
      </label>
      <OptionList id="palette" label="Matches" options={entries} picked={picked} onMark={setAt} onPick={pick} className="max-h-[50dvh]" />
      {!entries.length && <p className="px-5 pb-5 text-ink-2">Nothing matches.</p>}
    </>
  );
}

type Props = {
  sessions: SessionRec[];
  projects: ProjectRec[];
  commands: Command[];
  onRun: (id: string) => void;
  onProject: (id: string) => void;
};

export function Palette({ open, onClose, ...props }: Props & { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} label="Search" width={600} instant>
      <Search {...props} onClose={onClose} />
    </Dialog>
  );
}
