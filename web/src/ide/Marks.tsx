import { useId } from "react";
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

/** Fleet's pixel crown (from the Fleet pane), reduced to ink + the vermilion gem so it survives both themes. */
export function CrownMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={Math.max(12, Math.round((size * 9) / 14))}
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

/** Engraved Renaissance arch plate with a halftone sun: the product's ornament, drawn from scratch in tokens. */
export function ArchPlate({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  const rays = Array.from({ length: 21 }, (_, i) => {
    const a = Math.PI + (i / 20) * Math.PI;
    const cx = 210;
    const cy = 150;
    const r1 = 118;
    const r2 = i % 2 === 0 ? 152 : 136;
    return (
      <line
        key={i}
        x1={cx + Math.cos(a) * r1}
        y1={cy + Math.sin(a) * r1}
        x2={cx + Math.cos(a) * r2}
        y2={cy + Math.sin(a) * r2}
        className="stroke-ink-3"
        strokeOpacity="0.5"
      />
    );
  });
  return (
    <svg viewBox="0 0 420 260" className={className} aria-hidden="true" fill="none">
      <defs>
        <pattern id={"ht" + id} width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="1.3" cy="1.3" r="1.1" className="fill-ink-3" />
        </pattern>
        <clipPath id={"cl" + id}>
          <path d="M124 240V126C124 82 160 50 210 50s86 32 86 76v114z" />
        </clipPath>
      </defs>
      {rays}
      <g className="stroke-ink-3" strokeWidth="1.2">
        <path d="M96 240V120C96 60 144 22 210 22s114 38 114 98v120" />
        <path d="M110 240V122C110 70 152 36 210 36s100 34 100 86v118" strokeOpacity="0.6" />
        <path d="M124 240V126C124 82 160 50 210 50s86 32 86 76v114" strokeOpacity="0.45" />
        <path d="M210 22V0M198 10h24" strokeOpacity="0.7" />
        <path d="M96 120c-10-10-10-26 2-34M324 120c10-10 10-26-2-34" strokeOpacity="0.55" />
        <path d="M66 240h288" strokeOpacity="0.5" />
        <path d="M20 22h18M20 22v18M400 22h-18M400 22v18M20 238h18M20 238v-18M400 238h-18M400 238v-18" strokeOpacity="0.4" />
      </g>
      <g clipPath={"url(#cl" + id + ")"}>
        <rect x="124" y="50" width="172" height="190" fill={"url(#ht" + id + ")"} opacity="0.55" />
      </g>
      <path d="M176 200h68l-7-42-19 15-8-26-8 26-19-15z" className="fill-ink" opacity="0.85" />
      <rect x="176" y="204" width="68" height="4" className="fill-ink" opacity="0.85" />
      <path
        d="M210 6c1.4 8.4 5.2 12.2 13.6 13.6-8.4 1.4-12.2 5.2-13.6 13.6-1.4-8.4-5.2-12.2-13.6-13.6C204.8 18.2 208.6 14.4 210 6z"
        className="fill-blue"
      />
    </svg>
  );
}

/** The rubber stamp that marks a run's proof. VERIFIED takes the one accent; other verdicts use status tones. */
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
    VERIFIED: { word: "VERIFIED", tone: "border-blue text-blue" },
    NEEDS_CHECK: { word: "NEEDS CHECK", tone: "border-warning-foreground text-warning-foreground" },
    FAILED: { word: "FAILED", tone: "border-destructive-foreground text-destructive-foreground" },
    NO_CHANGES: { word: "NO CHANGES", tone: "border-hairline text-ink-3" },
    RUNNING: { word: "IN FLIGHT", tone: "border-ink-3 text-ink-2" },
  };
  const m = (verdict && meta[verdict]) || { word: "NO PROOF YET", tone: "border-hairline text-ink-3" };
  return (
    <span
      data-testid="verdict-stamp"
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-md border-[3px] border-double font-mono font-medium uppercase leading-none tracking-[0.08em]",
        size === "lg" ? "px-3.5 py-2 text-sm" : "px-2 py-1.5 text-xs",
        m.tone,
        className,
      )}
    >
      <span aria-hidden="true">✦</span>
      <span>{m.word}</span>
      <span aria-hidden="true">✦</span>
    </span>
  );
}

export function CornerMarks({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className={className} aria-hidden="true" fill="none">
      <path d="M0 12V0h12" className="stroke-ink-3" strokeOpacity="0.5" />
      <path d="M100 12V0H88" className="stroke-ink-3" strokeOpacity="0.5" />
      <path d="M0 88v12h12" className="stroke-ink-3" strokeOpacity="0.5" />
      <path d="M100 88v12H88" className="stroke-ink-3" strokeOpacity="0.5" />
    </svg>
  );
}
