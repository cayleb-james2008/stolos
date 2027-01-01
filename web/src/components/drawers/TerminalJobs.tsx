// The commands his shell has: the one that runs says so with a clock, and those behind it say that they wait.
import type { MouseEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Chase } from "@/components/ui/Mark";
import { useNow } from "@/lib/hooks";
import type { Job } from "@/lib/term";
import { ticking } from "@/lib/tool-text";

/** Beside the line of the command that runs. */
export function Running({ job, onStop }: { job: Job; onStop: (e: MouseEvent) => void }) {
  const now = useNow(true);
  return (
    <span className="ml-2 inline-flex items-center gap-1.5 align-middle font-sans text-ink-3">
      <Chase label="Running" />
      <span className="nums">{ticking(Math.max(0, now - job.startedAt!))}</span>
      <button type="button" aria-label="Stop this command" title="Ctrl+C" onClick={onStop} className="rounded-chip px-1 text-ink-2 hover:bg-track hover:text-ink">Stop</button>
    </span>
  );
}

/** Above the command line, until their turn comes. */
export function Waiting({ jobs, onDrop, onGive }: { jobs: Job[]; onDrop: (job: Job, e: MouseEvent) => void; onGive: (job: Job, e: MouseEvent) => void }) {
  return (
    <ul aria-label="Waiting commands" className="max-h-24 shrink-0 overflow-y-auto border-t border-hairline px-3 py-1 text-xs empty:hidden">
      {jobs.map((job) => (
        <li key={job.n} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-mono text-ink-2">$ {job.command}</span>
          <span className="shrink-0 text-ink-3">Waits</span>
          <Button variant="ghost" size="sm" title="For a program that asks you something" onClick={(e) => onGive(job, e)}>Answer with it</Button>
          <Button variant="ghost" size="sm" onClick={(e) => onDrop(job, e)}>Drop</Button>
        </li>
      ))}
    </ul>
  );
}
