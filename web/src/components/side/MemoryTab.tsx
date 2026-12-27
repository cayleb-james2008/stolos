// Vault notes, Tier-2 local index stats, Tier-3 live Hindsight recall search, and learned rules.
import { useState, type FormEvent } from "react";
import { BookOpen, Bookmark, Database, FileText, FolderClosed, Search, Sparkle, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { api, errText } from "@/lib/api";
import { plural } from "@/lib/tool-text";
import type { RunState } from "@/lib/run-state";
import type { HindsightFact, Learned } from "@/lib/types";
import { LearnedCard } from "./LearnedCard.tsx";

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section aria-label={title} className="card p-4">
    <h3 className="mb-2.5 font-medium">{title}</h3>
    {children}
  </section>
);

const Line = ({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) => (
  <li className="flex items-start gap-2.5 text-ink-2">
    <Icon className="mt-0.5 size-4 shrink-0 text-icon" aria-hidden="true" />
    <span className="min-w-0 break-words">{children}</span>
  </li>
);

export type Lessons = { learned: Learned; projectId: string | null; sessions: Set<string>; onOpenRun: (id: string) => void };

function parseFacts(payload: unknown): HindsightFact[] {
  if (!payload || typeof payload !== "object") return [];
  const p = payload as Record<string, unknown>;
  const list = Array.isArray(p.facts) ? p.facts : Array.isArray(p.results) ? p.results : Array.isArray(p.memories) ? p.memories : [];
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object" && typeof (item as Record<string, unknown>).text === "string"))
    .map((item) => ({
      text: String(item.text),
      ...(typeof item.type === "string" ? { type: item.type } : {}),
      ...(typeof item.score === "number" ? { score: item.score } : {}),
      ...(typeof item.source === "string" ? { source: item.source } : {}),
    }));
}

export function MemoryTab({ run, sessionId, vaultPath, lessons }: { run: RunState; sessionId: string | null; vaultPath: string; lessons: Lessons | null }) {
  const [problem, setProblem] = useState("");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<HindsightFact[] | null>(null);
  const [recallNote, setRecallNote] = useState("");

  const keep = async (note: string) => {
    try {
      await api("/api/sessions/" + sessionId + "/keep", { note });
      setProblem("");
    } catch (e) {
      setProblem(errText(e));
    }
  };

  const searchRecall = async (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) {
      setHits(null);
      setRecallNote("");
      return;
    }
    setSearching(true);
    setRecallNote("");
    try {
      const res = await api<Record<string, unknown>>("/api/memory/hindsight?q=" + encodeURIComponent(q));
      const found = parseFacts(res);
      setHits(found);
      if (!found.length) {
        setRecallNote(res?.offline ? "Long-term memory service is offline." : "No matching memories found.");
      }
    } catch {
      setHits([]);
      setRecallNote("Long-term memory search is not connected yet.");
    } finally {
      setSearching(false);
    }
  };

  const recalled = hits ?? run.memory?.hindsight ?? [];

  return (
    <div className="space-y-3">
      {lessons && <LearnedCard {...lessons} />}
      {run.noted.length > 0 && (
        <Card title="Written down in this run">
          <ul className="space-y-4">
            {run.noted.map((n) => (
              <li key={n.text} className="space-y-2">
                <p className="break-words">{n.text}</p>
                {n.kept ? <p className="text-meta text-ink-3">Every agent starts with this now.</p> : <Button onClick={() => void keep(n.text)}><Bookmark className="size-4 text-icon" aria-hidden="true" />Keep for every agent</Button>}
              </li>
            ))}
          </ul>
          {problem && <p role="alert" className="mt-2 break-words text-bad">{problem}</p>}
        </Card>
      )}
      <Card title="Long-term recall">
        <form onSubmit={(e) => void searchRecall(e)} className="flex items-center gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search long-term memory"
            placeholder="Search long-term memory"
            className="field text-meta"
          />
          <Button type="submit" size="sm" disabled={searching}>
            <Search className="size-3.5 text-icon" aria-hidden="true" />
            {searching ? "Searching" : "Search"}
          </Button>
        </form>
        {recallNote && <p className="mt-2.5 text-meta text-ink-2">{recallNote}</p>}
        {recalled.length > 0 && (
          <ul className="mt-3 space-y-2.5">
            {recalled.map((fact, idx) => (
              <li key={idx + "-" + fact.text.slice(0, 24)} className="space-y-1 border-t border-hairline pt-2.5 first:border-0 first:pt-0">
                <p className="text-meta break-words text-ink">{fact.text}</p>
                {(fact.type || fact.source) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {fact.type && <Badge tone="quiet">{fact.type}</Badge>}
                    {fact.source && <span className="truncate font-mono text-xs text-ink-3">{fact.source}</span>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Loaded for this run">
        {run.memory ? (
          <ul className="space-y-2">
            {run.memory.notes.map((note) => <Line key={note} icon={FileText}>{note}</Line>)}
            <Line icon={BookOpen}>{plural(run.memory.lessons, "lesson")}</Line>
            <Line icon={Sparkle}>{plural(run.memory.skills, "skill")} to choose from</Line>
            {run.memory.indexStats && (
              <Line icon={Database}>
                Local index: {plural(run.memory.indexStats.docs, "note")} ({run.memory.indexStats.ms} ms)
              </Line>
            )}
          </ul>
        ) : (
          <p className="text-ink-2">Your rules and notes load with the first message.</p>
        )}
      </Card>
      {run.skills.length > 0 && (
        <Card title="Skills it read">
          <ul className="space-y-2">{run.skills.map((s) => <Line key={s} icon={Sparkle}>{s}</Line>)}</ul>
        </Card>
      )}
      <p className="flex items-start gap-2 px-2 text-meta text-ink-3">
        <FolderClosed className="mt-0.5 size-4 shrink-0 text-icon" aria-hidden="true" />
        <span className="min-w-0 break-all">Notes live in {vaultPath}</span>
      </p>
    </div>
  );
}
