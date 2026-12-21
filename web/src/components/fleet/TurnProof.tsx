import { Suspense, type ComponentType } from "react";
import { FocusSheet, type Slots } from "@/chrome/FocusSheet";
import type { GateResult } from "@/lib/types";
import { VerdictStamp } from "@/components/Marks";

export type ProofRendererProps = {
  slots: Slots;
  gate: GateResult | null;
  quiet?: boolean;
  interrupted?: boolean;
  title: string;
  sessionId?: string;
  turnId?: string;
  onReplayEvent?: (seq: number) => void;
};

export type ProofRenderer = ComponentType<ProofRendererProps>;

/** A compact proof stamp inside the transcript; opens the full receipt sheet. */
export function TurnProof({ gate, id, turnId, sessionId, renderProof: RenderProof, onReplayEvent }: { gate: GateResult; id: string; turnId?: string; sessionId?: string; renderProof: ProofRenderer; onReplayEvent?: (seq: number) => void }) {
  const edits = gate.edits.length;
  const checks = gate.checks.length;
  const unchecked = gate.verdict === "NEEDS_CHECK" && edits > 0;
  const invalidPlan = Boolean(gate.done_contract?.invalid);
  return (
    <FocusSheet
      thing={"turn-proof-" + id}
      radius={14}
      triggerClassName="block w-full rounded-xl border border-hairline bg-surface px-4 py-3 text-left outline-none transition-colors duration-(--dur-reveal) hover:border-ink-3 hover:bg-track/40 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
      trigger={
        <div data-testid="turn-proof" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <VerdictStamp verdict={gate.verdict} />
          <span className="min-w-0 flex-1 truncate text-xs leading-5 text-ink-2">
            {unchecked ? (invalidPlan ? "Edit applied; the model's check plan was unusable" : "Edit applied, not checked yet") : gate.summary}
          </span>
          <span className="shrink-0 font-mono text-xs tabular-nums text-ink-3">
            {edits} {edits === 1 ? "edit" : "edits"} / {checks} {checks === 1 ? "check" : "checks"}
          </span>
        </div>
      }
      body={(slots) => (<Suspense fallback={null}><RenderProof slots={slots} gate={gate} quiet interrupted={false} title="Turn proof" sessionId={sessionId} turnId={turnId} onReplayEvent={onReplayEvent} /></Suspense>)}
    />
  );
}
