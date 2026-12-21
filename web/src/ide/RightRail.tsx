import { CheckCircle2, PencilLine, XCircle } from "lucide-react";
import { ProgressCircle } from "@/components/ProgressCircle/ProgressCircle";
import { Task, TaskContent, TaskItem, TaskTrigger } from "@/components/ai-elements/task";
import type { AppState, GateResult, SessionRec } from "@/lib/types";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { fmtNum } from "@/lib/format";
import { Button } from "@/components/ui/button";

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

  return (
    <section className="rounded-xl border border-hairline bg-surface p-4" aria-label="Context window">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-medium text-ink-3">Context</h2>
        <span className="font-mono text-xs tabular-nums text-ink-3">{pct}%</span>
      </div>
      <div className="mt-3 flex items-center gap-4">
        <ProgressCircle value={pct} max={100} radius={26} strokeWidth={5} variant={ringVariant} showAnimation={false} aria-label="Context window used">
          <span className="font-mono text-xs font-medium tabular-nums text-ink">{pct}%</span>
        </ProgressCircle>
        <dl className="min-w-0 flex-1 space-y-1 text-xs">
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-ink-3">Tokens</dt>
            <dd className="truncate text-right text-ink-3">
              <span className="font-mono tabular-nums text-ink-2">{fmtNum(used)}</span>
              {" of "}
              <span className="font-mono tabular-nums text-ink-2">{fmtNum(size)}</span>
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <dt className="text-ink-3">Last turn</dt>
            <dd className="truncate text-right text-ink-3">
              {lu ? (
                <>
                  <span className="font-mono tabular-nums text-ink-2">{fmtNum(lu.inputTokens)}</span>
                  {" in / "}
                  <span className="font-mono tabular-nums text-ink-2">{fmtNum(lu.outputTokens)}</span>
                  {" out"}
                </>
              ) : (
                "—"
              )}
            </dd>
          </div>
        </dl>
      </div>
      <div className="mt-3 grid grid-cols-[repeat(24,minmax(0,1fr))] gap-1" aria-hidden="true">
        {Array.from({ length: dots }, (_, i) => (
          <span key={i} className={"h-1.5 rounded-sm " + (i < lit ? "dot-lit" : "dot-dim")} />
        ))}
      </div>
      <p className="mt-2 text-xs leading-5 tabular-nums text-ink-3">
        {lit} of {dots} context slots
      </p>
      {pct >= 78 && onCompact ? (
        <Button variant="outline" size="sm" className="mt-3" onClick={onCompact} disabled={transcript.running}>
          Compact context
        </Button>
      ) : null}
    </section>
  );
}

function ProofSection({ gate, running, interrupted }: { gate: GateResult | null; running: boolean; interrupted: boolean }) {
  const edits = gate?.edits || [];
  const checks = gate?.checks || [];
  const unchecked = Boolean(gate && gate.verdict === "NEEDS_CHECK" && edits.length > 0);
  const invalidPlan = Boolean(gate?.done_contract?.invalid);
  return (
    <section className="rounded-xl border border-hairline bg-surface p-4" aria-label="Proof details">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-medium text-ink-3">Proof</h2>
        <span className="text-xs text-ink-3">{gate ? (gate.source === "rattle" ? "Rattle core" : "Mirror") : interrupted ? "Interrupted" : "Pending"}</span>
      </div>

      {gate ? (
        <div className="mt-3">
          {unchecked ? (
            <div data-testid="unchecked-proof-rail">
              <p className="text-sm font-medium leading-5 text-ink">{invalidPlan ? "Edit applied, check plan unusable" : "Edit applied, not checked yet"}</p>
              <p className="mt-1 text-xs leading-5 text-ink-2">
                {invalidPlan ? "The model's own check plan was unusable, and the edit is applied. Run a check to verify it." : "The change is in place. No check has run since the edit."}
              </p>
            </div>
          ) : (
            <p className="text-sm leading-5 text-ink-2">{gate.undo?.result ? gate.undo.result.summary : gate.summary}</p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <div className="text-xs text-ink-3">Edits</div>
              <div className="font-mono text-[28px] font-medium leading-8 tabular-nums text-ink">{edits.length}</div>
            </div>
            <div>
              <div className="text-xs text-ink-3">Checks</div>
              <div className="font-mono text-[28px] font-medium leading-8 tabular-nums text-ink">{checks.length}</div>
            </div>
          </div>

          {checks.length ? (
            <ul className="mt-3 space-y-2 border-t border-hairline pt-3">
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
                  <span className="shrink-0 font-mono text-xs leading-5 tabular-nums text-ink-3">
                    {c.exitCode === null ? (c.passed ? "ok" : "fail") : "exit " + c.exitCode}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}

          {edits.length ? (
            <div className="mt-3 flex items-center gap-2 border-t border-hairline pt-3 text-xs text-ink-3">
              <PencilLine className="size-4 shrink-0" aria-hidden="true" />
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
    <section className="rounded-xl border border-hairline bg-surface p-4" aria-label="Fleet method">
      <Task defaultOpen className="w-full">
        <TaskTrigger title="Fleet method" meta={state.method.steps.length + " steps"} />
        <TaskContent>
          <ol className="space-y-2">
            {state.method.steps.map((s, i) => (
              <li key={s.id}>
                <TaskItem>
                  <div className="flex gap-2">
                    <span className="w-4 shrink-0 font-mono text-xs leading-5 tabular-nums text-ink-3">{i + 1}</span>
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

function SkillsSection({ state }: { state: AppState }) {
  const shown = state.skills.slice(0, 6);
  const rest = Math.max(0, state.skills.length - shown.length);
  return (
    <section className="rounded-xl border border-hairline bg-surface p-4" aria-label="Skills">
      <h2 className="text-xs font-medium text-ink-3">Skills</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {shown.map((s) => (
          <span key={s.name} className="rounded-sm border border-hairline bg-track px-2 py-1 font-mono text-xs leading-4 text-ink-2">
            {"$" + s.name}
          </span>
        ))}
        {rest > 0 ? <span className="text-xs leading-5 tabular-nums text-ink-3">+{rest} more</span> : null}
      </div>
      <p className="mt-3 text-xs leading-5 text-ink-3">
        Solo run. Stolos runs one agent per run and does not create subagents.
      </p>
    </section>
  );
}

export function RightRail({ state, transcript, onCompact }: Props) {
  return (
    <aside className="relative z-10 hidden w-[304px] shrink-0 overflow-y-auto border-l border-hairline bg-board lg:block" aria-label="Run telemetry">
      <div className="space-y-4 p-4">
        <ContextSection transcript={transcript} onCompact={onCompact} />
        <ProofSection gate={transcript.gate} running={transcript.running} interrupted={transcript.stopReason === "connection_lost" && !transcript.running} />
        <MethodSection state={state} />
        <SkillsSection state={state} />
      </div>
    </aside>
  );
}
