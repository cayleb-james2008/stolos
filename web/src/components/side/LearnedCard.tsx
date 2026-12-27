// What Stolos learned from his corrections: each rule, what was measured, and 1-click revert or forget.
import { useState } from "react";
import { Globe, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Chase } from "@/components/ui/Mark";
import { api, errText } from "@/lib/api";
import { rightLine } from "@/lib/run-view";
import type { Learned, Rule } from "@/lib/types";

function RuleRow({ rule, onOpenRun, onProblem }: { rule: Rule; onOpenRun?: (id: string) => void; onProblem: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const act = async (what: "forget" | "everywhere" | "revert") => {
    setBusy(true);
    try {
      await api("/api/learned/" + encodeURIComponent(rule.id) + "/" + what, {});
      onProblem("");
    } catch (e) {
      onProblem(errText(e));
    }
    setBusy(false);
  };
  const proved = (rule.provedIn ?? []).map((p) => p.name);
  const where = !rule.projectId
    ? proved.length >= 2 ? " Proved in " + proved.join(" and ") + ". Holds in every project." : " Holds in every project."
    : "";
  const form = rule.form && rule.form !== "lesson" && rule.formPath ? rule.form : null;
  return (
    <li className="space-y-1.5 border-t border-hairline pt-3 first:border-0 first:pt-0">
      <p className="break-words">{rule.text}</p>
      <p className="text-meta break-words text-ink-3">
        {rightLine(rule)}
        {where}
        {form && <>{" "}Now a {form} at <code className="break-all">{rule.formPath}</code>.</>}
        {rule.from.said && <>{" "}You had said: <q>{rule.from.said}</q></>}
      </p>
      {rule.staleFor && <p className="text-meta break-words text-ink-3">Waiting to be tried again on {rule.staleFor.model}.</p>}
      <div className="flex flex-wrap gap-x-1 gap-y-1 -ml-2">
        {rule.everywhere === "suggested" && (
          <Button variant="ghost" disabled={busy} onClick={() => void act("everywhere")}>
            <Globe className="size-4 text-icon" aria-hidden="true" />Use in every project
          </Button>
        )}
        {onOpenRun && <Button variant="ghost" onClick={() => onOpenRun(rule.from.sessionId)}>Open the run</Button>}
        <Button variant="ghost" disabled={busy} onClick={() => void act("revert")} aria-label={"Revert: " + rule.text}>
          <RotateCcw className="size-4 text-icon" aria-hidden="true" />Revert
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void act("forget")} aria-label={"Forget: " + rule.text}>
          <Trash2 className="size-4 text-icon" aria-hidden="true" />Forget
        </Button>
      </div>
    </li>
  );
}

export function LearnedCard({ learned, projectId, sessions, onOpenRun }: {
  learned: Learned;
  projectId: string | null;
  /** The runs that still exist: only those can be opened. */
  sessions: Set<string>;
  onOpenRun: (id: string) => void;
}) {
  const [problem, setProblem] = useState("");
  const rules = learned.rules.filter((r) => !r.projectId || r.projectId === projectId);
  const gone = (learned.retired ?? []).filter((r) => !r.projectId || r.projectId === projectId);
  return (
    <section aria-label="Learned from your corrections" className="card p-4">
      <h3 className="mb-2.5 font-medium">Learned from your corrections</h3>
      {rules.length > 0 ? (
        <ul className="space-y-3">
          {rules.map((rule) => <RuleRow key={rule.id} rule={rule} onProblem={setProblem} onOpenRun={sessions.has(rule.from.sessionId) ? onOpenRun : undefined} />)}
        </ul>
      ) : (
        <p className="text-ink-2">When you correct a run or a recurring issue appears, Stolos tests the fix on a copy and keeps proven rules here.</p>
      )}
      {learned.evolution && (
        <p className="mt-3 border-t border-hairline pt-3 text-meta text-ink-3 tabular-nums">
          Evolution: {learned.evolution.active} active, {learned.evolution.promoted} promoted
        </p>
      )}
      {gone.length > 0 && (
        <div className="mt-3 space-y-1.5 border-t border-hairline pt-3">
          <p className="text-meta text-ink-3">No longer active</p>
          <ul className="space-y-1.5">
            {gone.map((r) => (
              <li key={r.id} className="space-y-0.5">
                <p className="break-words text-ink-2">{r.text}</p>
                <p className="text-meta break-words text-ink-3">{(r.how === "dropped" ? "Dropped: " : "Faded: ") + r.reason}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {learned.practising && (
        <p className="mt-3 flex items-start gap-2 border-t border-hairline pt-3 text-meta text-ink-2">
          <Chase className="mt-1" />
          <span className="min-w-0 break-words">Practising “{learned.practising.title}”. It stops when you send something.</span>
        </p>
      )}
      {learned.last && (
        <p className="mt-3 border-t border-hairline pt-3 text-meta break-words text-ink-3">{learned.last.line}</p>
      )}
      {problem && <p role="alert" className="mt-2 break-words text-bad">{problem}</p>}
    </section>
  );
}
