// The boxed interactive shell on the side streamed over SSE with command input, history, Clear and Stop controls.
import { memo, useEffect, useReducer, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { RotateCw, Square, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { api, errText, sessionUrl } from "@/lib/api";
import { join, keptFor, paint, type Job, type Kept, type TermLine, type Tone } from "@/lib/term";
import { Running, Waiting } from "./TerminalJobs.tsx";

type Status = "connecting" | "ready" | "stopped" | "error";

const STATUS_BADGE: Record<Status, [string, "quiet" | "good" | "warn" | "bad"]> = {
  connecting: ["Connecting", "quiet"],
  ready: ["Sandboxed", "good"],
  stopped: ["Stopped", "quiet"],
  error: ["Unavailable", "warn"],
};

const MADE_ROOM = "Stopped to make room for a newer one.";
const TONE: Record<Tone, string> = { "": "", good: "text-good", bad: "text-bad", warn: "text-warn", blue: "text-accent" };
const STREAM: Record<TermLine["stream"], string> = { stdout: "text-ink", stderr: "text-bad", input: "text-ink-2", info: "text-ink-2" };
const WAITING: Record<Status, string> = { connecting: "Run a command in the box", ready: "Run a command in the box", stopped: "Press Start for a new shell", error: "Press Start to try again" };

const Said = memo(({ line }: { line: TermLine }) => (
  <span className={"whitespace-pre-wrap " + STREAM[line.stream]}>
    {paint(line.text).map((piece, i) => (piece.tone ? <span key={i} className={TONE[piece.tone]}>{piece.text}</span> : piece.text))}
  </span>
));

/** The line of the command that runs, with its clock. */
const Asked = ({ line, job, onStop }: { line: TermLine; job: Job; onStop: () => void }) => (
  <span className={"whitespace-pre-wrap " + STREAM.input}>{line.text.trimEnd()}<Running job={job} onStop={onStop} />{"\n"}</span>
);

export function TerminalDrawer({ sessionId }: { sessionId: string }) {
  const [status, setStatus] = useState<Status>("connecting");
  const [nonce, setNonce] = useState(0);
  const [problem, setProblem] = useState("");
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const logRef = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const { lines, cmd, history, at } = keptFor(sessionId);
  const [jobs, setJobs] = useState<Job[]>([]);
  const running = jobs.find((job) => job.startedAt);

  /** What arrives late for a run goes to that run, whichever one he looks at by then. */
  const change = (run: string, next: (now: Kept) => Partial<Kept>) => {
    Object.assign(keptFor(run), next(keptFor(run)));
    redraw();
  };
  const append = (stream: TermLine["stream"], text: string, job?: number) => change(sessionId, (now) => ({ lines: join(now.lines, stream, text, job) }));
  /** A command gets its line when its turn comes. */
  const began = (job: Job) => keptFor(sessionId).lines.some((line) => line.job === job.n) || append("input", "$ " + job.command + "\n", job.n);

  useEffect(() => {
    setStatus("connecting");
    setProblem("");
    setJobs([]);
    let active = true;
    const source = new EventSource(sessionUrl(sessionId, "terminal/stream"));

    source.addEventListener("ready", (raw) => {
      if (!active) return;
      const { pid = null, room } = JSON.parse((raw as MessageEvent).data) as { pid?: number; room?: boolean };
      change(sessionId, (now) => {
        // The same shell went on meanwhile. A new one starts under what the old one said, and says so.
        if (now.pid === pid) return {};
        const why = room ? "\n" + MADE_ROOM + " A new shell started here.\n" : now.lines.length ? "\nA new shell started here.\n" : "";
        return { pid, seen: 0, lines: why ? join(now.lines, "info", why) : now.lines };
      });
      setStatus("ready");
      setProblem("");
    });
    source.addEventListener("output", (raw) => {
      if (!active) return;
      try {
        const { stream, data, n = 0 } = JSON.parse((raw as MessageEvent).data) as { stream?: "stdout" | "stderr"; data?: string; n?: number };
        if (typeof data !== "string" || !data || (n && n <= keptFor(sessionId).seen)) return;
        change(sessionId, (now) => ({ seen: n, lines: join(now.lines, stream === "stderr" ? "stderr" : "stdout", data) }));
      } catch {}
    });
    source.addEventListener("jobs", (raw) => {
      if (!active) return;
      const next = JSON.parse((raw as MessageEvent).data) as Job[];
      next.filter((job) => job.startedAt).forEach(began);
      setJobs(next);
    });
    source.addEventListener("exit", (raw) => {
      if (!active) return;
      setJobs([]);
      if ((JSON.parse((raw as MessageEvent).data) as { room?: boolean }).room) append("info", "\n" + MADE_ROOM + "\n");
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
    field.current?.focus();
    const clean = cmd.trim();
    if (!clean || status !== "ready") return;
    change(sessionId, (now) => ({ cmd: "", at: -1, history: [clean, ...now.history.slice(0, 49)] }));
    const job = Date.now();
    // Nothing before it: its line stands at once. Behind another it shows as waiting.
    if (!jobs.length) append("input", "$ " + clean + "\n", job);
    try {
      await api(sessionUrl(sessionId, "terminal/input"), { command: clean, job });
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

  const tell = (what: "interrupt" | "give", job: Job) => {
    field.current?.focus();
    void api(sessionUrl(sessionId, "terminal/" + what), { job: job.n }).catch((err) => setProblem(errText(err)));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const { selectionStart, selectionEnd } = e.currentTarget;
    // Ctrl+C with nothing marked is the terminal's; with something marked it copies.
    if (running && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === "c" && selectionStart === selectionEnd) {
      e.preventDefault();
      return tell("interrupt", running);
    }
    if (!history.length || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const next = e.key === "ArrowUp" ? Math.min(history.length - 1, at + 1) : Math.max(-1, at - 1);
    change(sessionId, () => ({ at: next, cmd: history[next] ?? "" }));
  };

  const [label, tone] = STATUS_BADGE[status];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-hairline px-3 py-2">
        <Badge tone={tone}>{label}</Badge>
        <span className="min-w-0 flex-1 truncate text-xs text-ink-2">Boxed project shell</span>
        <Button variant="ghost" size="icon" aria-label="Clear terminal" onClick={() => { change(sessionId, () => ({ lines: [] })); field.current?.focus(); }}>
          <Trash2 className="size-3.5" aria-hidden="true" />
        </Button>
        {status === "ready" ? (
          <Button variant="ghost" size="sm" aria-label="Stop terminal" onClick={() => void stop()}>
            <Square className="size-3 fill-current" aria-hidden="true" />
            Stop
          </Button>
        ) : (
          <Button variant="ghost" size="sm" aria-label="Restart terminal" onClick={() => { setNonce((n) => n + 1); field.current?.focus(); }}>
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
          lines.map((line) => (running && line.job === running.n ? <Asked key={line.id} line={line} job={running} onStop={() => tell("interrupt", running)} /> : <Said key={line.id} line={line} />))
        )}
      </div>
      <Waiting jobs={jobs.filter((job) => !job.startedAt)} onDrop={(job) => tell("interrupt", job)} onGive={(job) => tell("give", job)} />
      <form onSubmit={(e) => void send(e)} className="flex shrink-0 items-center gap-2 border-t border-hairline p-2.5">
        <input
          ref={field}
          value={cmd}
          onChange={(e) => change(sessionId, () => ({ cmd: e.target.value }))}
          onKeyDown={onKeyDown}
          aria-label="Terminal command"
          placeholder={WAITING[status]}
          spellCheck={false}
          autoCapitalize="off"
          className="field font-mono text-xs"
        />
        <Button type="submit" variant="primary" size="sm" disabled={status !== "ready" || !cmd.trim()}>Run</Button>
      </form>
    </div>
  );
}
