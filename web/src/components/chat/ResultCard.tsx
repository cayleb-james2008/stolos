// The end of a turn: how it went in one line, and the facts behind it as things to open.
import { memo, useEffect, useRef, useState } from "react";
import { ChevronRight, CircleAlert, CircleCheck, CircleStop, CircleX, FileDiff, Terminal, Undo2 } from "lucide-react";
import { Counts } from "@/components/DiffView";
import { Button, oneClick } from "@/components/ui/Button";
import { Fold } from "@/components/ui/Fold";
import { useUi } from "@/app/ui";
import { HEADLINES, TONES } from "@/lib/run-view";
import type { Changes, Check, Result } from "@/lib/types";
import { clock } from "@/lib/format";
import { useFocusKept } from "@/lib/hooks";
import { duration, plural } from "@/lib/tool-text";
import { cn } from "@/lib/utils";

const ICONS = { good: CircleCheck, warn: CircleAlert, bad: CircleX, quiet: CircleStop };
const COLORS = { good: "text-good", warn: "text-warn", bad: "text-bad", quiet: "text-icon" };

type Props = {
  result: Result;
  after: Check | null;
  before: Check | null;
  missing: Check | null;
  changes?: Changes;
  latest: boolean;
  /** A check he asked for after the work runs, and he has pressed Stop. */
  checking: boolean;
  stopping: boolean;
};

/** Whose word it is: the check's own output, who ran it and when. */
function Evidence({ check }: { check: Check }) {
  return (
    <div className="space-y-2 border-t border-hairline px-4 pt-3 pb-4">
      <p className="text-meta text-ink-2">
        Run by {check.by === "stolos" ? "Stolos, after the work" : "the agent, as part of the work"}, at {clock(check.at)}{check.seconds !== undefined ? ", in " + duration(check.seconds * 1000) : ""}
      </p>
      <pre className="code max-h-72 overflow-auto" tabIndex={0}>{"$ " + check.command + (check.tail ? "\n" + check.tail : "")}</pre>
    </div>
  );
}

export const ResultCard = memo(function ResultCard({ result, after, before, missing, changes, latest, checking, stopping }: Props) {
  const { actions, showDiff, openModels } = useUi();
  const [evidence, setEvidence] = useState(false);
  const [confirm, setConfirm] = useState(false);
  // What he pressed and what is not done yet.
  const [pressed, setBusy] = useState<"undo" | "check" | null>(null);
  const busy = pressed ?? (checking ? "check" : null);
  const card = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useFocusKept(card);
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);
  const during = (what: "undo" | "check", work: Promise<boolean>) => {
    setBusy(what);
    // The new result is drawn a moment after the answer. Until then the button must not offer itself again.
    void work.then((ok) => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        setBusy(null);
      }, ok ? 200 : 0);
    });
  };
  // A saved run may hold a word that is no longer used.
  const tone = result.limit ? "warn" : result.noCode ? "quiet" : (TONES[result.word] ?? "warn");
  const headline = result.noCode ? "Done" : (HEADLINES[result.word] ?? "Finished");
  const Icon = result.noCode ? CircleCheck : ICONS[tone];
  const files = changes?.files ?? [];
  // Beside another run only lost files come back: the rest may be the other one's work. A file with a note and no copy never does.
  const undoable = files.filter((f) => f.kept || (!result.shared && !f.note));
  const done = result.undo.done;
  // When the only check could not run, that is why nothing was checked.
  const notRun = result.word === "UNCHECKED" && !after ? missing?.line : undefined;
  const line = result.limit ? result.line : result.reason || notRun || after?.line || result.line;

  if (result.old) {
    return (
      <p className="flex items-start gap-2 text-meta text-ink-2">
        <Icon className={"mt-0.5 size-4 shrink-0 " + COLORS[tone]} aria-hidden="true" />
        <span className="min-w-0">{headline}{result.oldCommand ? ": " + result.oldCommand : ". " + result.line + "."}</span>
      </p>
    );
  }
  return (
    <section ref={card} aria-label="Result" data-result={result.word} className="card">
      <div className="flex items-start gap-3 p-4">
        <Icon className={cn("mt-0.5 size-5 shrink-0", COLORS[tone], tone === "good" && "tick")} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] leading-6 font-medium">{result.limit ? "Plan used up" : headline}</h3>
          {line && <p className="break-words text-ink-2">{line}</p>}
          {before && result.word === "FAILED_BEFORE" && <p className="break-words text-ink-2">Before your change: {before.line}</p>}
          {!!result.outside && <p className="text-ink-2">{plural(result.outside, "command")} you approved ran outside the box.</p>}
          {!!result.shared?.length && !result.sharedSaid && <p className="break-words text-ink-2">{result.shared.map((title) => "“" + title + "”").join(" and ")} worked in this folder at the same time, so its changes are in here too.</p>}
        </div>
      </div>
      <Fold open={Boolean(done)}>{() => (
        <div role="status" className="mx-4 mb-4 rounded-control bg-track px-3 py-2">
          <p>Undone: {plural(done!.restored.length, "file")} put back</p>
          {done!.kept.map((k) => <p key={k.path} className="break-words text-warn">Kept {k.path}: {k.why}</p>)}
        </div>
      )}</Fold>
      <div {...oneClick} className="flex flex-wrap items-center gap-2 px-4 pb-4 pl-4 empty:hidden sm:pl-12">
        {result.limit && <Button variant="primary" onClick={openModels}>Pick another model</Button>}
        {result.word === "UNCHECKED" && !result.noCode && latest && !done && <Button variant="primary" aria-disabled={busy !== null} onClick={() => !busy && during("check", actions.check())}>{busy === "check" ? "Checking" : "Check now"}</Button>}
        {busy === "check" && <Button variant="ghost" aria-disabled={stopping} onClick={() => !stopping && void actions.stop()}>{stopping ? "Stopping" : "Stop"}</Button>}
        {files.length > 0 && (
          <Button onClick={() => showDiff(result.turnId)}>
            <FileDiff className="size-4 text-icon" aria-hidden="true" />
            <span className="sr-only">View changes: </span>
            {plural(files.length, "file")}
            <Counts added={files.reduce((n, f) => n + f.added, 0)} removed={files.reduce((n, f) => n + f.removed, 0)} />
          </Button>
        )}
        {after && (
          <Button aria-expanded={evidence} onClick={() => setEvidence(!evidence)} className="max-w-full min-w-0 shrink">
            <Terminal className="size-4 shrink-0 text-icon" aria-hidden="true" />
            <span className="sr-only">{evidence ? "Hide output of " : "Show output of "}</span>
            <span className="min-w-0 truncate font-mono text-xs font-normal">{after.command}</span>
            <ChevronRight className={cn("size-3.5 shrink-0 text-icon transition-transform duration-(--press)", evidence && "rotate-90")} aria-hidden="true" />
          </Button>
        )}
        {result.undo.ready && undoable.length > 0 && !done && !confirm && (
          <Button variant="ghost" data-next aria-disabled={busy !== null} onClick={() => !busy && setConfirm(true)}>
            <Undo2 className="size-4" aria-hidden="true" />
            {busy === "undo" ? "Undoing" : "Undo"}
          </Button>
        )}
        {confirm && !done && (
          <>
            <Button variant="danger" onClick={() => { setConfirm(false); during("undo", actions.undo(result.turnId)); }}>Undo {plural(undoable.length, "file")}</Button>
            <Button variant="ghost" data-next onClick={() => setConfirm(false)}>Keep them</Button>
          </>
        )}
      </div>
      <Fold open={evidence && Boolean(after)}>{() => <Evidence check={after!} />}</Fold>
    </section>
  );
});