import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { DiffPreview } from "@/lib/types";

export function DiffView({ diff, maxLines = 24 }: { diff: DiffPreview; maxLines?: number }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? diff.lines : diff.lines.slice(0, maxLines);
  const hidden = diff.lines.length - shown.length;
  const canCollapse = expanded && diff.lines.length > maxLines;
  return (
    <div className="overflow-hidden rounded-xl border border-hairline bg-[var(--code-bg)]">
      <div className="flex items-center gap-2 border-b border-hairline bg-track/70 px-2.5 py-1.5 font-mono text-xs leading-5">
        <span className="min-w-0 flex-1 truncate text-ink-2">{diff.path || "file"}</span>
        <span className="text-success-foreground">+{diff.additions}</span>
        <span className="text-destructive-foreground">-{diff.deletions}</span>
      </div>
      <div className="max-h-72 overflow-auto py-0.5 font-mono text-xs leading-5 text-ink">
        {shown.map((l, i) => (
          <div
            key={i}
            className={
              "grid grid-cols-[20px_minmax(0,1fr)] " +
              (l.t === "add" ? "bg-dot-online/10" : l.t === "del" ? "bg-dot-red/10" : "")
            }
          >
            <span className="select-none text-center text-ink-3" aria-hidden="true">
              {l.t === "add" ? "+" : l.t === "del" ? "-" : l.t === "hunk" ? "…" : " "}
            </span>
            <span className="whitespace-pre-wrap break-words pr-2">{l.text || " "}</span>
          </div>
        ))}
      </div>
      {hidden > 0 ? (
        <div className="flex items-center justify-between gap-2 border-t border-hairline px-2.5 py-1.5 text-xs text-ink-3">
          <span className="min-w-0">
            {hidden} more {hidden === 1 ? "line" : "lines"}
          </span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setExpanded(true)}
            className="h-6 shrink-0 px-2 text-xs text-ink-2"
          >
            {diff.truncated ? `Show preview (${diff.lines.length} lines)` : `Show all ${diff.lines.length} lines`}
          </Button>
        </div>
      ) : canCollapse ? (
        <div className="flex justify-end border-t border-hairline px-2.5 py-1.5">
          <Button variant="ghost" size="xs" onClick={() => setExpanded(false)} className="h-6 px-2 text-xs text-ink-2">
            Collapse diff
          </Button>
        </div>
      ) : null}
      {diff.truncated ? (
        <div className="border-t border-hairline px-2.5 py-1.5 text-xs text-ink-3">
          Large diff trimmed by the server; open the file to see everything.
        </div>
      ) : null}
    </div>
  );
}
