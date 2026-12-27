// Boxed interactive shell drawer streamed over SSE with command input, history, Clear and Stop controls.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { RotateCw, Square, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { api, errText, sessionUrl } from "@/lib/api";

type TermLine = { id: number; stream: "stdout" | "stderr" | "input" | "info"; text: string };
type Status = "connecting" | "ready" | "stopped" | "error";

const STATUS_BADGE: Record<Status, [string, "quiet" | "good" | "warn" | "bad"]> = {
  connecting: ["Connecting", "quiet"],
  ready: ["Sandboxed", "good"],
  stopped: ["Stopped", "quiet"],
  error: ["Unavailable", "warn"],
};

export function TerminalDrawer({ sessionId }: { sessionId: string }) {
  const [status, setStatus] = useState<Status>("connecting");
  const [lines, setLines] = useState<TermLine[]>([]);
  const [cmd, setCmd] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [histAt, setHistAt] = useState(-1);
  const [nonce, setNonce] = useState(0);
  const [problem, setProblem] = useState("");
  const seq = useRef(1);
  const logRef = useRef<HTMLDivElement>(null);

  const append = (stream: TermLine["stream"], text: string) => {
    setLines((cur) => [...cur.slice(-300), { id: seq.current++, stream, text }]);
  };

  useEffect(() => {
    setStatus("connecting");
    setProblem("");
    let active = true;
    const source = new EventSource(sessionUrl(sessionId, "terminal/stream"));

    source.addEventListener("ready", () => {
      if (!active) return;
      setStatus("ready");
      setProblem("");
    });
    source.addEventListener("output", (raw) => {
      if (!active) return;
      try {
        const payload = JSON.parse((raw as MessageEvent).data) as { stream?: "stdout" | "stderr"; data?: string };
        if (typeof payload.data === "string" && payload.data) append(payload.stream === "stderr" ? "stderr" : "stdout", payload.data);
      } catch {}
    });
    source.addEventListener("exit", () => {
      if (!active) return;
      setStatus("stopped");
      source.close();
    });
    source.onerror = () => {
      if (!active) return;
      setStatus((cur) => (cur === "stopped" ? "stopped" : "error"));
      source.close();
    };
    return () => {
      active = false;
      source.close();
    };
  }, [sessionId, nonce]);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const clean = cmd.trim();
    if (!clean || status !== "ready") return;
    setCmd("");
    setHistAt(-1);
    setHistory((h) => [clean, ...h.slice(0, 49)]);
    append("input", "$ " + clean + "\n");
    try {
      await api(sessionUrl(sessionId, "terminal/input"), { command: clean });
      setProblem("");
    } catch (err) {
      setProblem(errText(err));
    }
  };

  const stop = async () => {
    try {
      await api(sessionUrl(sessionId, "terminal/stop"), {});
      setStatus("stopped");
      setProblem("");
    } catch (err) {
      setProblem(errText(err));
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!history.length) return;
    if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.min(history.length - 1, histAt + 1);
      setHistAt(next);
      setCmd(history[next] ?? "");
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = histAt - 1;
      setHistAt(next);
      setCmd(next >= 0 ? (history[next] ?? "") : "");
    }
  };

  const [label, tone] = STATUS_BADGE[status];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-hairline px-3 py-2">
        <Badge tone={tone}>{label}</Badge>
        <span className="min-w-0 flex-1 truncate text-xs text-ink-2">Boxed project shell</span>
        <Button variant="ghost" size="icon" aria-label="Clear terminal" onClick={() => setLines([])}>
          <Trash2 className="size-3.5" aria-hidden="true" />
        </Button>
        {status === "ready" ? (
          <Button variant="ghost" size="sm" aria-label="Stop terminal" onClick={() => void stop()}>
            <Square className="size-3 fill-current" aria-hidden="true" />
            Stop
          </Button>
        ) : (
          <Button variant="ghost" size="sm" aria-label="Restart terminal" onClick={() => setNonce((n) => n + 1)}>
            <RotateCw className="size-3.5" aria-hidden="true" />
            Start
          </Button>
        )}
      </div>
      {problem && <p role="alert" className="border-b border-hairline bg-bad-soft px-3 py-2 text-xs text-bad">{problem}</p>}
      <div ref={logRef} role="log" aria-label="Terminal output" aria-live="polite" tabIndex={0} className="min-h-0 flex-1 overflow-auto bg-board px-3 py-2.5 font-mono text-xs leading-5 text-ink">
        {lines.length === 0 ? (
          <p className="text-ink-2">
            {status === "error"
              ? "The sandboxed terminal could not start for this session."
              : status === "stopped"
                ? "Shell stopped. Press Start to open a fresh sandboxed shell."
                : "Ready inside the project sandbox. Run a command below."}
          </p>
        ) : (
          lines.map((line) => (
            <span
              key={line.id}
              className={line.stream === "stderr" ? "whitespace-pre-wrap text-bad" : line.stream === "input" ? "whitespace-pre-wrap text-ink-2" : "whitespace-pre-wrap text-ink"}
            >
              {line.text}
            </span>
          ))
        )}
      </div>
      <form onSubmit={(e) => void send(e)} className="flex shrink-0 items-center gap-2 border-t border-hairline p-2.5">
        <input
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          onKeyDown={onKeyDown}
          aria-label="Terminal command"
          placeholder="Run a command in the box"
          disabled={status !== "ready"}
          className="field font-mono text-xs"
        />
        <Button type="submit" variant="primary" size="sm" disabled={status !== "ready" || !cmd.trim()}>Run</Button>
      </form>
    </div>
  );
}
