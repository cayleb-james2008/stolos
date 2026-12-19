import { CheckCircle2, PencilLine, XCircle } from "lucide-react";
import { ProgressCircle } from "@/components/ProgressCircle/ProgressCircle";
import { Task, TaskContent, TaskItem, TaskTrigger } from "@/components/ai-elements/task";
import type { AppState, GateResult, SessionRec } from "@/lib/types";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { fmtNum } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { KairosArcAccent, SignalSparkline } from "./KairosVisuals";

type Props = {
  state: AppState;
  session: SessionRec | null;
  transcript: TranscriptState;
  onCompact?: () => void;
};

function ContextSection({ transcript, onCompact }: { transcript: TranscriptState; onCompact?: () => void }) {
  const used = transcript.usage.used;
  const size = transcript.usage.size;
  const pct = used !== null && size ? Math.min(100, Math.max(0, Math.round((used / size) * 100))) : 0;
  const lu = transcript.lastTurnUsage;
  const dots = 96;
  const lit = Math.round((pct / 100) * dots);
  const ringVariant = pct >= 92 ? "error" : pct >= 78 ? "warning" : "default";
  const tools = transcript.toolOrder.map((id) => transcript.tools[id]).filter(Boolean);
  const activity = tools.length
    ? tools.reduce<number[]>((acc, tool) => {
        const prev = acc[acc.length - 1] || 0;
        acc.push(prev + (tool.status === "completed" ? 1 : tool.status === "failed" ? 0.4 : 0.7));
        return acc;
      }, [0])
    : [0, 0];
  const activityTone = tools.some((t) => t.status === "failed")
    ? "pink"
    : tools.some((t) => t.status === "pending" || t.status === "in_progress")
      ? "cyan"
      : "green";

  return (
    <section className="kairos-card p-3" aria-label="Context window">
      <div className="flex items-center justify-between">
        <h2 className="kairos-label">Context</h2>
        <span className="font-mono text-xs text-ink-3">{pct}%</span>
      </div>
      <div className="mt-3 flex items-center gap-4">
        <div className={cn("kairos-ring", ringVariant === "warning" && "kairos-ring-warn", ringVariant === "error" && "kairos-ring-error")}>
          <ProgressCircle value={pct} max={100} radius={26} strokeWidth={5} variant={ringVariant} showAnimation={false} aria-label="Context window used">
            <span className="font-mono text-xs font-medium text-ink">{pct}%</span>
          </ProgressCircle>
        </div>
        <dl className="min-w-0 flex-1 space-y-1 text-xs">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-ink-3">Tokens</dt>
            <dd className="truncate text-right font-mono text-ink-2">
              {fmtNum(used)} <span className="text-ink-3">of {fmtNum(size)}</span>
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-ink-3">Last turn</dt>
            <dd className="truncate text-right font-mono text-ink-2">
              {lu ? fmtNum(lu.inputTokens) + " in / " + fmtNum(lu.outputTokens) + " out" : "—"}
            </dd>
          </div>
        </dl>
      </div>
      <div className="mt-3 grid grid-cols-[repeat(24,minmax(0,1fr))] gap-1" aria-hidden="true">
        {Array.from({ length: dots }, (_, i) => (
          <span key={i} className={"h-1.5 rounded-sm " + (i < lit ? "dot-lit" : "dot-dim")} />
        ))}
      </div>
      <p className="mt-2 text-xs leading-5 text-ink-3">
        {lit} of {dots} context dots in use
      </p>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-hairline pt-2">
        <span className="kairos-label">Activity {tools.length}</span>
        <SignalSparkline values={activity} tone={activityTone} />
      </div>
      <KairosArcAccent className="mt-1.5 h-7 w-full opacity-80" />
      {pct >= 78 && onCompact ? (
        <Button variant="outline" size="sm" className="mt-2.5" onClick={onCompact} disabled={transcript.running}>
          Compact context
        </Button>
      ) : null}
    </section>
  );
}

function ProofSection({ gate, running, interrupted }: { gate: GateResult | null; running: boolean; interrupted: boolean }) {
  const edits = gate?.edits || [];
  const checks = gate?.checks || [];
  return (
    <section className="kairos-card p-3" aria-label="Proof details">
      <div className="flex items-center justify-between">
        <h2 className="kairos-label">Proof</h2>
        <span className="kairos-label">{gate ? (gate.source === "rattle" ? "Rattle core" : "Mirror") : interrupted ? "Interrupted" : "Pending"}</span>
      </div>

      {gate ? (
        <div className="kairos-card-soft mt-2.5 p-3">
          <p className="text-sm leading-5 text-ink-2">{gate.summary}</p>
          <div className="mt-2.5 grid grid-cols-2 gap-3">
            <div>
              <div className="kairos-label">Edits</div>
              <div className="font-mono text-2xl leading-7 text-ink">{edits.length}</div>
            </div>
            <div>
              <div className="kairos-label">Checks</div>
              <div className="font-mono text-2xl leading-7 text-ink">{checks.length}</div>
            </div>
          </div>

          {checks.length ? (
            <ul className="mt-3 space-y-1.5 border-t border-hairline pt-2.5">
              {checks.slice(-3).map((c, i) => (
                <li key={i} className="flex items-start gap-2">
                  {c.passed ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success-foreground" aria-hidden="true" />
                  ) : (
                    <XCircle className="mt-0.5 size-4 shrink-0 text-destructive-foreground" aria-hidden="true" />
                  )}
                  <code className="min-w-0 flex-1 truncate font-mono text-xs leading-5 text-ink-2" title={c.command}>
                    {c.command}
                  </code>
                  <span className="shrink-0 font-mono text-xs leading-5 text-ink-3">
                    {c.exitCode === null ? (c.passed ? "ok" : "fail") : "exit " + c.exitCode}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {edits.length ? (
            <div className="mt-2.5 flex items-center gap-2 border-t border-hairline pt-2.5 text-xs text-ink-3">
              <PencilLine className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-mono">{edits[edits.length - 1].path || "edit"}</span>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="mt-2 text-sm leading-5 text-ink-2">
          {running
            ? "The proof is written when the turn ends."
            : interrupted
              ? "The last turn was interrupted before a proof was written."
              : "No proof yet. A check must pass after the last edit."}
        </p>
      )}
    </section>
  );
}

function MethodSection({ state }: { state: AppState }) {
  return (
    <section className="kairos-card p-3" aria-label="Fleet method">
      <Task defaultOpen className="w-full">
        <TaskTrigger title={"Fleet method · " + state.method.steps.length + " steps"} />
        <TaskContent>
          <ol className="space-y-2">
            {state.method.steps.map((s, i) => (
              <li key={s.id}>
                <TaskItem>
                  <div className="flex gap-2">
                    <span className="w-4 shrink-0 font-mono text-xs leading-5 text-ink-3">{String(i + 1).padStart(2, "0")}</span>
                    <span className="min-w-0">
                      <span className="block text-sm leading-5 text-ink">{s.label}</span>
                      <span className="block text-xs leading-5 text-ink-3">{s.hint}</span>
                    </span>
                  </div>
                </TaskItem>
              </li>
            ))}
          </ol>
        </TaskContent>
      </Task>
    </section>
  );
}

function SkillsSection({ state, delegates }: { state: AppState; delegates: string[] }) {
  const shown = state.skills.slice(0, 6);
  const rest = Math.max(0, state.skills.length - shown.length);
  return (
    <section className="kairos-card p-3" aria-label="Skills and delegates">
      <h2 className="kairos-label">Skills</h2>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {shown.map((s) => (
          <span key={s.name} className="rounded-full border border-hairline bg-track px-2 py-1 font-mono text-xs leading-5 text-ink-2">
            {"$" + s.name}
          </span>
        ))}
        {rest > 0 ? <span className="text-xs leading-5 text-ink-3">+{rest} more</span> : null}
      </div>
      <p className="mt-2.5 text-xs leading-5 text-ink-3">
        {delegates.length ? "Delegates: " + delegates.join(", ") : "Solo run. Subagents appear here when a run delegates."}
      </p>
    </section>
  );
}

export function RightRail({ state, transcript, onCompact }: Props) {
  const delegates = transcript.toolOrder
    .map((id) => transcript.tools[id])
    .filter((t) => t && /subagent|delegate|spawn_agent|agent_/i.test((t.name || "") + " " + (t.title || "")))
    .map((t) => t.title || t.name || "delegate");
  return (
    <aside className="relative z-10 hidden w-[304px] shrink-0 overflow-y-auto border-l border-hairline bg-transparent lg:block" aria-label="Run telemetry">
      <div className="space-y-3 p-3">
        <ContextSection transcript={transcript} onCompact={onCompact} />
        <ProofSection gate={transcript.gate} running={transcript.running} interrupted={transcript.stopReason === "connection_lost" && !transcript.running} />
        <MethodSection state={state} />
        <SkillsSection state={state} delegates={delegates} />
      </div>
    </aside>
  );
}
