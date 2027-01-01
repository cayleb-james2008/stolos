import type { DiffPreview } from "@/lib/types";

const MARK = { add: "+", del: "−", hunk: "…", ctx: " " };
const BACK = { add: "bg-good-soft", del: "bg-bad-soft", hunk: "text-ink-3", ctx: "" };
const SIGN = { add: "text-good", del: "text-bad", hunk: "text-ink-3", ctx: "" };

/** Where in the file the lines below stand. What is there instead of lines, such as "too big to show", stays as it is. */
function place(text: string): string {
  const at = /^@@.*?\+(\d+)|^(?:@@ )?line (\d+)/.exec(text);
  return at ? "line " + Math.max(1, Number(at[1] ?? at[2])) : text;
}

export function DiffView({ diff, tall }: { diff: DiffPreview; tall?: boolean }) {
  return (
    <div className="overflow-hidden rounded-control border border-hairline bg-surface">
      <div tabIndex={0} role="region" aria-label={"Changes in " + diff.path} className={"overflow-auto py-1.5 font-mono text-xs leading-5 " + (tall ? "" : "max-h-72")}>
        {diff.lines.map((l, i) => l.t === "hunk" && !i && place(l.text) === "line 1" ? null : (
          <div key={i} className={"grid grid-cols-[28px_minmax(0,1fr)] " + BACK[l.t]}>
            <span className={"text-center select-none " + SIGN[l.t]}>{MARK[l.t]}</span>
            <span className="pr-3 break-words whitespace-pre-wrap">{l.t === "hunk" ? place(l.text) : l.text || " "}</span>
          </div>
        ))}
        {!diff.lines.length && <p className="px-3 py-1 text-ink-3">No text to show.</p>}
      </div>
      {diff.truncated && <p className="border-t border-hairline px-3 py-1.5 text-xs text-ink-3">Only the first part is shown.</p>}
    </div>
  );
}

export function Counts({ added, removed }: { added: number; removed: number }) {
  // A picture or a film has no lines to count.
  if (!added && !removed) return null;
  return (
    <span className="nums shrink-0 font-normal">
      {added > 0 && <span className="text-good">+{added}</span>}
      {added > 0 && removed > 0 && " "}
      {removed > 0 && <span className="text-bad">−{removed}</span>}
    </span>
  );
}