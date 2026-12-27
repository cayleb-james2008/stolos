// Sandboxed localhost preview iframe and live artifact inspector for agent-drawn UI blocks and tool pictures.
import { useMemo, useState, type FormEvent } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Piece } from "@/components/pieces/Piece";
import { Button } from "@/components/ui/Button";
import { api, errText, sessionUrl } from "@/lib/api";
import type { RunState } from "@/lib/run-state";
import { cn } from "@/lib/utils";

type Mode = "page" | "artifacts";
export type RunArtifact =
  | { id: string; kind: "ui" | "ui-html"; source: string }
  | { id: string; kind: "picture"; name: string };

/** Allow only same-origin preview paths or loopback localhost URLs inside the preview iframe. */
export function isSafePreviewUrl(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (s.startsWith("/preview/")) return !s.includes("..");
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  } catch {
    return false;
  }
}

const FENCE = /```(ui-html|ui)\s*\n([\s\S]*?)```/g;

export function extractArtifacts(run: RunState): RunArtifact[] {
  const out: RunArtifact[] = [];
  for (const item of run.items) {
    if (item.kind === "agent") {
      let match: RegExpExecArray | null;
      FENCE.lastIndex = 0;
      let idx = 0;
      while ((match = FENCE.exec(item.text)) !== null) {
        out.push({ id: `${item.id}-p-${idx++}`, kind: match[1] as "ui" | "ui-html", source: match[2]!.trim() });
      }
    } else if (item.kind === "work" && item.pictures?.length) {
      for (const name of item.pictures) out.push({ id: `${item.id}-img-${name}`, kind: "picture", name });
    }
  }
  return out;
}

export function PreviewDrawer({ sessionId, run, previewBase }: { sessionId: string; run: RunState; previewBase: string | null }) {
  const artifacts = useMemo(() => extractArtifacts(run), [run]);
  const [mode, setMode] = useState<Mode>(() => (artifacts.length > 0 && !previewBase ? "artifacts" : "page"));
  const [input, setInput] = useState(() => (previewBase ? previewBase + "index.html" : ""));
  const [loadedUrl, setLoadedUrl] = useState("");
  const [frameKey, setFrameKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const openUrl = async (e: FormEvent) => {
    e.preventDefault();
    const raw = input.trim();
    if (!isSafePreviewUrl(raw)) {
      setError("Only localhost, 127.0.0.1, or /preview/ addresses can open here.");
      return;
    }
    setError("");
    if (raw.startsWith("/preview/")) {
      setLoadedUrl(raw);
      setFrameKey((k) => k + 1);
      return;
    }
    setBusy(true);
    try {
      const target = new URL(raw);
      const portNum = Number(target.port || (target.protocol === "https:" ? 443 : 80));
      const samePort = String(portNum) === window.location.port;
      if (!samePort) {
        const mapped = await api<{ port: number | null }>(sessionUrl(sessionId, "open-port"), { port: portNum }).catch(() => null);
        if (mapped?.port) target.port = String(mapped.port);
      }
      setLoadedUrl(target.toString());
      setFrameKey((k) => k + 1);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline px-3 py-2">
        <div role="tablist" aria-label="Preview mode" className="grid grid-cols-2 rounded-control bg-track p-0.5">
          {([["page", "Local page"], ["artifacts", "Artifacts"]] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              onClick={() => setMode(id)}
              className={cn(
                "h-7 rounded-chip px-2.5 text-xs font-medium transition-colors duration-(--press) pointer-coarse:h-10",
                mode === id ? "bg-surface text-ink shadow-sheet" : "text-ink-2 hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {mode === "page" && loadedUrl && (
          <div className="flex items-center gap-0.5">
            <Button variant="ghost" size="icon" aria-label="Reload preview" onClick={() => setFrameKey((k) => k + 1)}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon" aria-label="Open preview in new tab" onClick={() => window.open(loadedUrl, "_blank", "noopener,noreferrer")}>
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>

      {mode === "page" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <form onSubmit={(e) => void openUrl(e)} className="flex shrink-0 items-center gap-2 border-b border-hairline p-2.5">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              aria-label="Preview URL"
              placeholder="http://localhost:3000"
              className="field font-mono text-xs"
            />
            <Button type="submit" size="sm" variant="primary" disabled={busy || !input.trim()}>Load</Button>
          </form>
          {error && <p role="alert" className="border-b border-hairline bg-bad-soft px-3 py-2 text-xs text-bad">{error}</p>}
          {loadedUrl ? (
            <iframe
              key={frameKey}
              src={loadedUrl}
              title="Live preview"
              sandbox="allow-scripts allow-forms"
              className="min-h-0 w-full flex-1 border-0 bg-surface"
            />
          ) : (
            <div className="p-4 text-meta text-ink-2">
              Enter a local address such as <code className="font-mono text-xs">http://localhost:3000</code>, or switch to Artifacts to inspect drawings and screenshots from this run.
            </div>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {artifacts.length === 0 ? (
            <p className="p-1 text-meta text-ink-2">No visual blocks or tool pictures in this run yet.</p>
          ) : (
            artifacts.map((art) => (
              <div key={art.id} className="space-y-2">
                {art.kind === "picture" ? (
                  <img
                    src={sessionUrl(sessionId, "pictures/" + encodeURIComponent(art.name))}
                    alt={"Run artifact " + art.name}
                    className="w-full rounded-control border border-hairline object-contain"
                  />
                ) : (
                  <Piece kind={art.kind} source={art.source} />
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
