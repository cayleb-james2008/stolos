import { cn } from "@/lib/utils";
import type { GateVerdict } from "@/lib/types";

const CROWN_ROWS = [
  "......hh......",
  ".hh...gg...hh.",
  ".gg..gggg..gg.",
  ".ggg.gggg.ggg.",
  ".gggggggggggg.",
  ".gGrrrGGbbGgg.",
  ".gggggggggggg.",
  ".mmmmmmmmmmmm.",
  "..dddddddddd..",
];

/** Fleet's pixel crown: ink body with the signal gem. */
export function CrownMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={Math.max(10, Math.round((size * 9) / 14))}
      viewBox="0 0 14 9"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      {CROWN_ROWS.flatMap((row, y) =>
        [...row].map((cell, x) => {
          if (cell === ".") return null;
          const tone =
            cell === "h"
              ? "fill-ink-2"
              : cell === "r" || cell === "b" || cell === "G"
                ? "fill-blue"
                : cell === "m" || cell === "d"
                  ? "fill-ink-2"
                  : "fill-ink";
          return <rect key={x + ":" + y} x={x} y={y} width="1" height="1" className={tone} />;
        }),
      )}
    </svg>
  );
}

/** The proof stamp: emerald for VERIFIED, neutral for an unchecked edit, red for a failed check. */
export function VerdictStamp({
  verdict,
  size = "sm",
  className,
}: {
  verdict: GateVerdict | "RUNNING" | null;
  size?: "sm" | "lg";
  className?: string;
}) {
  const meta: Record<string, { word: string; tone: string }> = {
    VERIFIED: { word: "VERIFIED", tone: "stamp-verified" },
    NEEDS_CHECK: { word: "NOT CHECKED", tone: "stamp-quiet" },
    UNPROVEN: { word: "UNPROVEN", tone: "stamp-quiet" },
    FAILED: { word: "FAILED", tone: "stamp-fail" },
    CHECK_PASSED: { word: "CHECK PASSED", tone: "stamp-verified" },
    CHECK_FAILED: { word: "CHECK FAILED", tone: "stamp-fail" },
    "NOT VERIFIED": { word: "NOT VERIFIED", tone: "stamp-fail" },
    INCONCLUSIVE: { word: "INCONCLUSIVE", tone: "stamp-warn" },
    DONE: { word: "DONE", tone: "stamp-quiet" },
    NO_CHANGES: { word: "NO CHANGES", tone: "stamp-quiet" },
    RUNNING: { word: "IN FLIGHT", tone: "stamp-quiet" },
  };
  const m = (verdict && meta[verdict]) || { word: "NO PROOF YET", tone: "stamp-quiet" };
  return (
    <span
      data-testid="verdict-stamp"
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-sm border font-mono font-medium leading-none tracking-normal",
        size === "lg" ? "px-3 py-1.5 text-sm" : "px-2 py-1 text-xs",
        m.tone,
        className,
      )}
    >
      <span>{m.word}</span>
    </span>
  );
}
