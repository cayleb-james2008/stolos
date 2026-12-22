// His tool servers for the settings: each one, what it offers or why it does not answer, and Ask, Always or Off.
import { useCallback, useEffect, useState } from "react";
import { api, errText } from "@/lib/api";
import { plural } from "@/lib/tool-text";
import { cn } from "@/lib/utils";
import type { ToolInfo, ToolUse } from "@/lib/types";

const CHOICES: [ToolUse, string][] = [
  ["ask", "Ask"],
  ["always", "Always"],
  ["off", "Off"],
];

export function ConnectedTools() {
  const [tools, setTools] = useState<ToolInfo[] | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    api<{ tools: ToolInfo[] }>("/api/tools")
      .then((out) => setTools(out.tools))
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
  if (!tools.length) return <p className="text-ink-2">{problem || "No tool servers are set up in OpenCode."}</p>;
  return (
    <div className="space-y-2">
      {problem && <p role="alert" className="break-words text-bad">{problem}</p>}
      <ul className="space-y-3">
        {tools.map((t) => (
          <li key={t.name} className="card flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <h4 className="font-medium">{t.title}</h4>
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
