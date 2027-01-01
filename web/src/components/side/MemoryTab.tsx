// What was learned, what this run wrote down and loaded, the skills it read, and where the notes are.
import { Database, FileText, FolderClosed, Sparkle, type LucideIcon } from "lucide-react";
import { plural } from "@/lib/tool-text";
import type { RunState } from "@/lib/run-state";
import type { Learned } from "@/lib/types";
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

/** `elsewhere`: another app loads this run's rules and notes, and does not say which. */
export function MemoryTab({ run, vaultPath, lessons, elsewhere }: { run: RunState; vaultPath: string; lessons: Lessons | null; elsewhere: boolean }) {
  return (
    <div className="space-y-3">
      {lessons && <LearnedCard {...lessons} />}
      {run.noted.length > 0 && (
        <Card title="Written down in this run">
          <ul className="space-y-4">
            {run.noted.map((n) => (
              <li key={n.text} className="break-words">{n.text}</li>
            ))}
          </ul>
        </Card>
      )}
      {!elsewhere && <Card title="Loaded for this run">
        {run.memory ? (
          <ul className="space-y-2">
            {run.memory.notes.map((note) => <Line key={note} icon={FileText}>{note}</Line>)}
            <Line icon={Sparkle}>{plural(run.memory.skills, "skill")} to choose from</Line>
            {run.memory.indexStats && (
              <Line icon={Database}>
                {plural(run.memory.indexStats.docs, "note")}
              </Line>
            )}
          </ul>
        ) : (
          <p className="text-ink-2">Your rules and notes load with the first message.</p>
        )}
      </Card>}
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
