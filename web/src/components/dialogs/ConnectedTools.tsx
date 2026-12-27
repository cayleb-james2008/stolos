// Connected tool servers with Code-Mode token savings meter, Fleet auto-trust indicator, and Ask/Always/Off switches.
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { api, errText } from "@/lib/api";
import { compactNumber } from "@/lib/format";
import { plural } from "@/lib/tool-text";
import { cn } from "@/lib/utils";
import type { ToolInfo, ToolUse } from "@/lib/types";

type CodeModeStats = {
  enabled?: boolean;
  rawSchemaTokens?: number;
  codeModeTokens?: number;
  hybridDoorTokens?: number;
  savedPct?: number;
};

const CHOICES: [ToolUse, string][] = [
  ["ask", "Ask"],
  ["always", "Always"],
  ["off", "Off"],
];

export function ConnectedTools() {
  const [tools, setTools] = useState<ToolInfo[] | null>(null);
  const [codeMode, setCodeMode] = useState<CodeModeStats | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    api<{ tools: ToolInfo[]; codeMode?: CodeModeStats }>("/api/tools")
      .then((out) => {
        setTools(out.tools);
        if (out.codeMode && typeof out.codeMode.savedPct === "number") setCodeMode(out.codeMode);
      })
      .catch((err) => {
        setTools([]);
        setProblem(errText(err));
      });
  }, []);

  const choose = useCallback(async (name: string, use: ToolUse) => {
    setProblem("");
    try {
      await api("/api/tools/" + encodeURIComponent(name), { use });
      setTools((before) => before?.map((t) => (t.name === name ? { ...t, use } : t)) ?? before);
    } catch (err) {
      setProblem(errText(err));
    }
  }, []);

  if (tools === null) return <p className="text-ink-2">Checking your tool servers…</p>;
  if (!tools.length) return <p className="text-ink-2">{problem || "No tool servers are connected yet."}</p>;

  const saved = codeMode?.enabled !== false && typeof codeMode?.savedPct === "number" && codeMode.savedPct > 0 ? codeMode.savedPct : null;
  const loadedTokens = codeMode?.hybridDoorTokens ?? codeMode?.codeModeTokens;

  return (
    <div className="space-y-3">
      {problem && <p role="alert" className="break-words text-bad">{problem}</p>}
      {saved !== null && (
        <div className="card space-y-2 p-4">
          <div className="flex items-center justify-between gap-2 text-meta">
            <span className="font-medium text-ink">On-demand tool loading</span>
            <span className="tabular-nums text-good">{Math.round(saved)}% fewer tokens</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-track" role="meter" aria-label="Tool context saved" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(saved)}>
            <div className="h-full rounded-full bg-dot-green" style={{ width: Math.min(100, Math.max(0, saved)) + "%" }} />
          </div>
          {loadedTokens !== undefined && codeMode?.rawSchemaTokens !== undefined && (
            <p className="text-xs text-ink-3 tabular-nums">
              {compactNumber(loadedTokens)} tokens loaded instead of {compactNumber(codeMode.rawSchemaTokens)} across all tool schemas.
            </p>
          )}
        </div>
      )}
      <ul className="space-y-3">
        {tools.map((t) => (
          <li key={t.name} className="card flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="font-medium">{t.title}</h4>
                {t.name === "fleet" && t.use === "always" && <Badge tone="good">Auto-trusted</Badge>}
              </div>
              <p className="break-words text-meta text-ink-2">{t.tools === null ? t.note || "It does not answer." : plural(t.tools, "tool")}</p>
            </div>
            <div role="radiogroup" aria-label={"Use " + t.title} className="flex rounded-control bg-track p-0.5">
              {CHOICES.map(([id, label]) => (
                <label
                  key={id}
                  className={cn(
                    "flex h-8 cursor-pointer items-center rounded-chip px-2.5 text-meta font-medium transition-colors duration-(--press) has-focus-visible:outline-2 has-focus-visible:outline-accent pointer-coarse:h-11",
                    t.use === id ? "bg-surface text-ink shadow-sheet" : "text-ink-2 hover:text-ink",
                  )}
                >
                  <input type="radio" name={"tool-" + t.name} className="sr-only" checked={t.use === id} onChange={() => void choose(t.name, id)} />
                  {label}
                </label>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
