// What his last request changed and what was checked, what earlier ones changed, and what is not committed yet.
import { Check, ChevronRight, CircleAlert, Minus, X } from "lucide-react";
import { Chase } from "@/components/ui/Mark";
import { Counts } from "@/components/DiffView";
import { useUi } from "@/app/ui";
import { workingHelpers } from "@/lib/run-view";
import { changedSoFar } from "@/lib/side-view";
import { duration, plural } from "@/lib/tool-text";
import type { RunState } from "@/lib/run-state";
import type { Check as CheckRun, FileChange } from "@/lib/types";
import { Uncommitted } from "./Uncommitted.tsx";

const Heading = ({ children, note }: { children: string; note?: string }) => (
  <div className="flex items-baseline justify-between gap-2 px-4 pt-3.5 pb-1.5">
    <h3 className="font-medium">{children}</h3>
    {note && <span className="text-meta text-ink-3 tabular-nums">{note}</span>}
  </div>
);

function FileRow({ file, onClick }: { file: FileChange; onClick: () => void }) {
  const cut = file.path.lastIndexOf("/") + 1;
  return (
    <button type="button" onClick={onClick} title={file.path} className={"row min-h-8 px-2.5" + (file.note ? " py-1.5" : "")}>
      <span className="min-w-0 flex-1">
        <span className={"flex min-w-0 items-baseline " + (file.status === "deleted" ? "line-through" : "")}>
          {cut > 0 && <span className="min-w-0 shrink truncate text-meta text-ink-3">{file.path.slice(0, cut)}</span>}
          <span className="max-w-full shrink-0 truncate text-meta">{file.path.slice(cut)}</span>
        </span>
        {file.note && <span className="block text-xs text-ink-3">{file.note}</span>}
      </span>
      {!file.note && file.status !== "changed" && <span className="shrink-0 text-xs text-ink-3">{file.status === "added" ? "New" : "Deleted"}</span>}
      {!file.note && <Counts added={file.added} removed={file.removed} />}
    </button>
  );
}

const MARKS = { passed: [Check, "text-good", "Passed"], failed: [X, "text-bad", "Failed"], timeout: [CircleAlert, "text-warn", "Timed out"], missing: [Minus, "text-icon", "Not run"] } as const;
const BESIDE: Record<string, string> = { before: "Without the change", "old-tests": "With the old tests" };

function CheckRow({ check }: { check: CheckRun }) {
  const [Icon, color, word] = check.state === "running" ? [null, "", "Running"] as const : MARKS[check.state] ?? MARKS.failed;
  const beside = BESIDE[check.when ?? ""];
  return (
    <details className="group">
      <summary className="row min-h-9 px-2.5 py-1.5">
        <span className="grid w-4 shrink-0 place-items-center">
          {Icon ? <Icon className={"size-4 " + (beside && check.state === "failed" ? "text-icon" : color)} role="img" aria-label={word} /> : <Chase label={word} />}
        </span>
        <span className="min-w-0 flex-1">
          {check.state === "missing"
            ? <span className="block truncate text-meta text-ink-2">{check.line || "Could not run " + check.command}</span>
            : <span className="block truncate font-mono text-xs leading-5">{check.command}</span>}
          {beside && <span className="block text-xs text-ink-3">{beside}</span>}
        </span>
        {check.seconds !== undefined && <span className="nums shrink-0 text-ink-3">{duration(check.seconds * 1000)}</span>}
        <ChevronRight className="size-3.5 shrink-0 text-icon transition-transform duration-(--press) group-open:rotate-90" aria-hidden="true" />
      </summary>
      <div className="space-y-2 px-2.5 pt-1 pb-3 pl-8.5 text-meta">
        <p className="break-words text-ink-2">{check.line || word}</p>
        {check.names && check.names.length > 0 && <ul className="list-disc space-y-0.5 pl-4 break-words">{check.names.map((n) => <li key={n}>{n}</li>)}</ul>}
        {check.tail && <pre className="code max-h-60 overflow-auto" tabIndex={0}>{check.tail}</pre>}
      </div>
    </details>
  );
}

export function ChangesTab({ run, sessionId }: { run: RunState; sessionId: string | null }) {
  const { showDiff, find } = useUi();
  const files = run.changes[run.turnId]?.files ?? [];
  // Until the work is done its steps are what is known; a click brings one up in the chat.
  const works = run.running || workingHelpers(run).length > 0;
  const soFar = works && !files.length ? changedSoFar(run) : [];
  // Each request that changed files, under his own words for it.
  const asked = new Map<string, string>();
  let last = "A request";
  for (const item of run.items) {
    if (item.kind === "you") last = item.text || last;
    else if ("turnId" in item && !asked.has(item.turnId)) asked.set(item.turnId, last);
  }
  const each = Object.values(run.changes).filter((c) => c.files.length > 0).reverse();
  const nothing = run.results[run.turnId]?.old
    ? "This run is from before version 0.11. Its changes are not listed here."
    : run.turnId ? "Your last request changed no files." : "What a run changes shows here.";
  const checks = run.checks.filter((c) => c.turnId === run.turnId).slice(-5).reverse();

  return (
    <div className="space-y-3">
      {files.length > 0 ? (
        <section aria-label="Changes" className="card pb-1.5">
          <Heading note={plural(files.length, "file")}>Changed by your last request</Heading>
          <ul className="px-1.5">{files.map((f) => <li key={f.path}><FileRow file={f} onClick={() => showDiff(run.turnId, f.path)} /></li>)}</ul>
        </section>
      ) : soFar.length > 0 ? (
        <section aria-label="Changes" className="card pb-1.5">
          <Heading note={plural(soFar.length, "file")}>Changed so far</Heading>
          <ul className="px-1.5">{soFar.map(({ file, id }) => <li key={file.path}><FileRow file={file} onClick={() => find({ id })} /></li>)}</ul>
        </section>
      ) : (
        <p className="px-2 pt-2 text-ink-2">{works ? "It has changed no files so far." : nothing}</p>
      )}
      {checks.length > 0 && (
        <section aria-label="Checks" className="card pb-1.5">
          <Heading>Checks</Heading>
          <div className="px-1.5">{checks.map((c) => <CheckRow key={c.id} check={c} />)}</div>
        </section>
      )}
      {each.some((c) => c.turnId !== run.turnId) && (
        <section aria-label="Changes by request" className="card pb-1.5">
          <Heading>What each request changed</Heading>
          <ul className="px-1.5">
            {each.slice(0, 6).map((c) => (
              <li key={c.turnId}>
                <button type="button" onClick={() => showDiff(c.turnId)} className="row min-h-8 px-2.5 text-meta">
                  <span className="min-w-0 flex-1 truncate">{asked.get(c.turnId) ?? "A request"}</span>
                  <span className="nums shrink-0 text-ink-3">{plural(c.files.length, "file")}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => showDiff("all")} className="row mx-1.5 min-h-8 px-2.5 text-meta text-accent">
            Everything this run changed
            <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
          </button>
        </section>
      )}
      {sessionId && <Uncommitted sessionId={sessionId} stamp={run.turnId + (run.running ? " at work" : "")} />}
    </div>
  );
}