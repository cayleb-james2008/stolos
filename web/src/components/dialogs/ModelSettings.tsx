// Each model connection in words, its allowance meters when known, and a key box when one is missing.
import { useState, type CSSProperties, type FormEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { LOW, moment, OUT } from "../../../../opencode/gui/side.ts";
import { errText } from "@/lib/api";
import type { Connections } from "@/app/useConnections";
import type { ConnectionInfo, QuotaMeter } from "@/lib/types";

// Hidden as it is typed without being a password field, so no browser offers to keep the key.
const MASKED = typeof CSS !== "undefined" && CSS.supports("-webkit-text-security", "disc")
  ? { type: "text", style: { WebkitTextSecurity: "disc" } as CSSProperties }
  : { type: "password" };

const STATES = {
  ready: ["Connected", "good"],
  "needs-key": ["Not connected", "quiet"],
  "signed-out": ["Signed out", "warn"],
  error: ["Not working", "bad"],
} as const;

/** Services he signs in to locally: there is no key to give and none to take away. */
const SIGN_IN = ["claude", "chatgpt", "codex", "opencode", "google", "gemini", "pi"];
const WHERE: Record<string, string> = {
  "opencode-go": "opencode.ai, Console, API keys",
  openrouter: "openrouter.ai, Settings, Keys",
  "nvidia-nim": "build.nvidia.com, API Keys",
};

function metersFor(c: ConnectionInfo): QuotaMeter[] {
  const seen = new Set<string>();
  const out: QuotaMeter[] = [];
  for (const m of [...(c.quota ?? []), ...(c.usage ?? [])]) {
    if (seen.has(m.label)) continue;
    seen.add(m.label);
    out.push(m);
  }
  return out;
}

function Connection({ c, connections }: { c: ConnectionInfo; connections: Connections }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [word, tone] = c.missing && c.state !== "ready" ? (["Not installed", "quiet"] as const) : (STATES[c.state] ?? STATES.error);
  const needsKey = c.state === "needs-key" || (c.state !== "ready" && !SIGN_IN.includes(c.id));
  const meters = metersFor(c);

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    if (!key.trim()) return;
    setBusy(true);
    const failed = await connections.connect(c.id, key.trim());
    setProblem(failed);
    setBusy(false);
    setKey("");
  };

  return (
    <li className="card space-y-3 p-4">
      <div className="flex items-center gap-2">
        <h4 className="flex-1 font-medium">{c.name}</h4>
        <Badge tone={tone}>{word}</Badge>
      </div>
      {c.note && <p className="break-words text-ink-2">{c.note}</p>}
      {meters.map((u) => (
        <div key={u.label} className="space-y-1.5">
          <div className="flex justify-between gap-2 text-meta">
            <span className="text-ink-2">{u.label}</span>
            <span className="tabular-nums">{Math.round(u.percent)}% used{u.resetsAt && Date.parse(u.resetsAt) > Date.now() ? ", starts over " + moment(Date.parse(u.resetsAt), Date.now()) : ""}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-track" role="meter" aria-label={c.name + ", " + u.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(u.percent)}>
            <div className={"h-full rounded-full " + (u.percent >= OUT ? "bg-dot-red" : u.percent >= LOW ? "bg-dot-amber" : "bg-accent")} style={{ width: Math.min(100, u.percent) + "%" }} />
          </div>
        </div>
      ))}
      {needsKey && (
        <form onSubmit={connect} className="space-y-1.5">
          <div className="flex gap-2">
            <input className="field" {...MASKED} autoComplete="off" spellCheck={false} autoCapitalize="off" value={key} onChange={(e) => setKey(e.target.value)} aria-label={c.name + " key"} placeholder="Paste your key" />
            <Button size="md" variant="primary" type="submit" disabled={!key.trim() || busy}>{busy ? "Checking" : "Connect"}</Button>
          </div>
          {WHERE[c.id] && <p className="text-xs text-ink-3">Find it at {WHERE[c.id]}</p>}
        </form>
      )}
      {problem && <p role="alert" className="break-words text-bad">{problem}</p>}
      {c.state === "ready" && !SIGN_IN.includes(c.id) && (
        <Button onClick={() => void connections.forget(c.id).catch((e) => setProblem(errText(e)))}>Disconnect</Button>
      )}
    </li>
  );
}

export function ModelSettings({ connections }: { connections: Connections }) {
  if (!connections.connections.length) return <p className="text-ink-2">The server has not listed any connection.</p>;
  return <ul className="space-y-3">{connections.connections.map((c) => <Connection key={c.id} c={c} connections={connections} />)}</ul>;
}
