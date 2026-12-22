// A run with nothing in it: one question over the message box, and under it at most three real ways to begin.
import { useEffect, useState } from "react";
import { CircleX, CornerUpLeft, ListTodo, type LucideIcon } from "lucide-react";
import { Crown } from "@/components/brand/Crown";
import { api, sessionUrl } from "@/lib/api";
import { runTitle, timeAgo } from "@/lib/format";
import { reduceEvents } from "@/lib/run-state";
import { lastResult, turnChecks } from "@/lib/run-view";
import type { FleetEvent, SessionRec } from "@/lib/types";

type Starter = { icon: LucideIcon; label: string; what: string; note?: string; text?: string; openId?: string };

function startersFrom(prev: SessionRec, events: FleetEvent[]): Starter[] {
  const run = reduceEvents(events);
  const out: Starter[] = [];
  const result = lastResult(run) ?? Object.values(run.results).at(-1);
  const check = result && (result.word === "FAILED" || result.word === "CHECK_FAILED") ? turnChecks(run, result.turnId).after : null;
  if (check) out.push({ icon: CircleX, label: "Fix the failing check", what: check.command, text: "The check `" + check.command + "` is failing. Find out why and fix it." });
  const left = run.plan.filter((p) => p.state !== "done");
  if (left.length) out.push({ icon: ListTodo, label: "Finish the plan", what: left[0]!.text, text: "Finish what was left of the last plan:\n" + left.map((p) => "- " + p.text).join("\n") });
  out.push({ icon: CornerUpLeft, label: "Go back to", what: runTitle(prev.title), note: timeAgo(prev.updatedAt), openId: prev.id });
  return out.slice(0, 3);
}

export function Hello({ project }: { project: string }) {
  return (
    <div className="flex flex-col items-center gap-5 px-5 pb-7 text-center">
      <Crown size={56} />
      <h2 className="text-title font-medium">What should we do{project ? " in " + project : ""}?</h2>
    </div>
  );
}

export function Starters({ previous, onWrite, onOpen }: { previous: SessionRec | null; onWrite: (text: string) => void; onOpen: (id: string) => void }) {
  const [starters, setStarters] = useState<Starter[]>([]);
  useEffect(() => {
    setStarters([]);
    if (!previous) return;
    let gone = false;
    api<{ events: FleetEvent[]; metaEvents?: FleetEvent[] }>(sessionUrl(previous.id))
      .then((page) => !gone && setStarters(startersFrom(previous, [...(page.metaEvents ?? []), ...page.events].sort((a, b) => a.seq - b.seq))))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [previous?.id]);

  return (
    <ul aria-label="Ways to begin" className="mx-auto w-full max-w-190 px-5 pt-4">
      {starters.map(({ icon: Icon, label, what, note, text, openId }) => (
        <li key={label}>
          <button type="button" onClick={() => (openId ? onOpen(openId) : onWrite(text!))} className="row min-h-10 px-3">
            <Icon className="size-4 shrink-0 text-icon" aria-hidden="true" />
            <span className="shrink-0">{label}</span>
            <span className="min-w-0 flex-1 truncate text-ink-3">{what}</span>
            {note && <span className="shrink-0 text-xs text-ink-3 tabular-nums">{note}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}