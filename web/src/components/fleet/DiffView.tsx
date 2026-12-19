import type { DiffPreview } from "@/lib/types";

export function DiffView({ diff, maxLines = 24 }: { diff: DiffPreview; maxLines?: number }) {
  const shown = diff.lines.slice(0, maxLines);
  const hidden = diff.lines.length - shown.length;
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
        <div className="border-t border-hairline px-2.5 py-1.5 text-xs text-ink-3">{hidden} more lines, trimmed in this view</div>
      ) : null}
    </div>
  );
}
