// Kairos signal motifs: small, token-coloured SVG data visuals. Static and aria-hidden so they
// support the dashboard feel without adding noise for assistive tech or motion.

export function SignalSparkline({
  values,
  tone = "green",
  className,
}: {
  values: number[];
  tone?: "green" | "pink" | "cyan";
  className?: string;
}) {
  const data = values.length >= 2 ? values : [0, 0];
  const w = 96;
  const h = 24;
  const pad = 3;
  const max = Math.max(...data, 1);
  const pts = data.map((v, i) => {
    const x = pad + (i / (data.length - 1)) * (w - pad * 2);
    const y = h - pad - (Math.max(0, v) / max) * (h - pad * 2);
    return [x, y] as const;
  });
  const last = pts[pts.length - 1];
  const color = tone === "pink" ? "var(--signal-pink)" : tone === "cyan" ? "var(--signal-cyan)" : "var(--signal-green)";
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      className={className}
      style={{ color }}
    >
      <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="var(--hairline)" strokeWidth="1" strokeDasharray="2 4" />
      <polyline
        points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.85"
      />
      <circle cx={last[0]} cy={last[1]} r="2.2" fill="currentColor" className="kairos-node" />
    </svg>
  );
}

/** Decorative radar/constellation field for empty and start states. */
export function KairosSignalField({ className }: { className?: string }) {
  const cx = 210;
  const cy = 160;
  const nodes = [
    [92, 86, "var(--signal-cyan)"],
    [318, 72, "var(--signal-pink)"],
    [338, 214, "var(--signal-green)"],
    [120, 246, "var(--signal-green)"],
    [248, 116, "var(--signal-pink)"],
    [286, 274, "var(--signal-cyan)"],
  ] as const;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 420 340"
      className={className}
      fill="none"
    >
      {[58, 104, 150, 196].map((r, i) => (
        <circle
          key={r}
          cx={cx}
          cy={cy}
          r={r}
          stroke="var(--hairline)"
          strokeWidth="1"
          strokeDasharray={i % 2 === 0 ? "2 7" : undefined}
        />
      ))}
      {[0, 30, 60, 90, 120, 150].map((deg) => {
        const a = (deg * Math.PI) / 180;
        return (
          <line
            key={deg}
            x1={cx - Math.cos(a) * 196}
            y1={cy - Math.sin(a) * 196}
            x2={cx + Math.cos(a) * 196}
            y2={cy + Math.sin(a) * 196}
            stroke="var(--grid-line)"
            strokeWidth="1"
          />
        );
      })}
      <path
        d="M40 252 C110 190 152 236 210 160 S308 82 388 114"
        stroke="var(--signal-cyan)"
        strokeOpacity="0.55"
        strokeWidth="1.25"
        className="kairos-arc"
      />
      <path
        d="M28 112 C96 70 144 150 218 122 S330 190 398 236"
        stroke="var(--signal-pink)"
        strokeOpacity="0.48"
        strokeWidth="1.25"
        strokeDasharray="2 6"
        className="kairos-arc"
      />
      <path
        d="M64 286 C130 250 176 292 238 246 S328 174 392 162"
        stroke="var(--signal-green)"
        strokeOpacity="0.52"
        strokeWidth="1.25"
        className="kairos-arc"
      />
      {nodes.map(([x, y, color]) => (
        <g key={`${x}-${y}`} style={{ color }}>
          <circle cx={x} cy={y} r="8" fill="currentColor" opacity="0.12" />
          <circle cx={x} cy={y} r="2.6" fill="currentColor" className="kairos-node" />
        </g>
      ))}
    </svg>
  );
}

/** Thin curved/dotted Kairos accent for compact cards (decorative, token-coloured). */
export function KairosArcAccent({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 120 28" className={className} fill="none" preserveAspectRatio="none">
      <path d="M3 22 C 27 3, 63 2, 117 17" stroke="var(--signal-cyan)" strokeWidth="1" strokeDasharray="2 5" opacity="0.7" className="kairos-arc" />
      <path d="M3 18 C 30 9, 72 8, 117 24" stroke="var(--signal-pink)" strokeWidth="1" opacity="0.45" className="kairos-arc" />
      <circle cx="33" cy="11" r="2" fill="var(--signal-cyan)" className="kairos-node" />
      <circle cx="81" cy="10" r="2" fill="var(--signal-pink)" className="kairos-node" />
      <circle cx="108" cy="19" r="1.6" fill="var(--signal-green)" className="kairos-node" />
    </svg>
  );
}
