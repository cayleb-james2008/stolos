// One quiet line for a stretch of work. It opens to the steps, a step opens to its diff or output.
import { memo, useState } from "react";
import { ChevronRight, FileText, Globe, Pencil, Search, Sparkle, Terminal } from "lucide-react";
import { DiffView } from "@/components/DiffView";
import { Fold } from "@/components/ui/Fold";
import type { Item } from "@/lib/run-state";
import type { ToolState } from "@/lib/types";
import { commandOf, outputOf, refused, stepKind, stepWords, workSummary } from "@/lib/tool-text";
import { ToolPictures } from "./ToolPictures.tsx";
import { cn } from "@/lib/utils";

type Work = Extract<Item, { kind: "work" }>;

const ICONS = { read: FileText, search: Search, change: Pencil, command: Terminal, web: Globe, other: Sparkle };

function Step({ tool }: { tool: ToolState }) {
  const [open, setOpen] = useState(false);
  const no = refused(tool), failed = tool.status === "failed" && !no;
  const command = commandOf(tool);
  const output = outputOf(tool);
  const more = Boolean(tool.diff || command || (output && tool.kind !== "read"));
  const Icon = ICONS[stepKind(tool)];
  const row = (
    <>
      <Icon className="size-4 shrink-0 text-icon" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">{stepWords(tool, tool.status !== "completed" && !failed)}</span>
      {failed && <span className="shrink-0 text-bad">Failed</span>}
      {no && <span className="shrink-0">{tool.refused === "no" ? "You said no" : "Has not run"}</span>}
      {more && <ChevronRight className={cn("size-3.5 shrink-0 text-icon transition-transform duration-(--press)", open && "rotate-90")} aria-hidden="true" />}
    </>
  );
  return (
    <li>
      {more ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="row min-h-8 px-2">{row}</button> : <p className="flex min-h-8 items-center gap-2 px-2">{row}</p>}
      <Fold open={open}>{() => (
        <div className="mt-1 mb-2 space-y-2 pr-2 pl-8 text-ink">
          {command && <pre className="code">{command}</pre>}
          {tool.diff ? <DiffView diff={tool.diff} /> : output && <pre className="code max-h-60 overflow-auto" tabIndex={0}>{output.slice(-8000)}</pre>}
        </div>
      )}</Fold>
    </li>
  );
}

/** `waited`: how long of it the work stood still for his answer. */
export const WorkLine = memo(function WorkLine({ item, sessionId, over, waited }: { item: Work; sessionId: string; over: boolean; waited: number }) {
  const [open, setOpen] = useState(false);
  const text = workSummary(item.steps, item.endedAt - item.startedAt - waited, over);
  if (!text) return null;
  return (
    <div className="text-meta text-ink-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-ml-1 inline-flex min-h-7 max-w-full items-center gap-1 rounded-control pr-2 pl-0.5 text-left transition-colors duration-(--press) hover:text-ink pointer-coarse:min-h-11">
        <ChevronRight className={cn("size-4 shrink-0 text-icon transition-transform duration-(--press)", open && "rotate-90")} aria-hidden="true" />
        <span className="min-w-0 truncate tabular-nums">{text}</span>
      </button>
      {item.pictures?.length ? <ToolPictures sessionId={sessionId} names={item.pictures} /> : null}
      <Fold open={open}>{() => <ul className="card mt-1.5 p-1.5">{item.steps.map((t) => <Step key={t.toolCallId} tool={t} />)}</ul>}</Fold>
    </div>
  );
});