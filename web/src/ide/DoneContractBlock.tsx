import { CheckCircle2, CircleAlert, XCircle } from "lucide-react";
import type { DoneContract, DoneContractCriterion, DoneContractResult } from "@/lib/types";
import { fmtClockSec } from "@/lib/format";
import { ReplayLink } from "@/ide/ReplayLink";

function stateWord(state: string): string {
  switch (state) {
    case "pass":
      return "passed";
    case "fail":
      return "failed";
    case "exists":
      return "exists";
    case "absent":
      return "absent";
    case "error":
      return "could not run";
    case "missing":
      return "missing";
    default:
      return state;
  }
}

function resultLine(label: string, r: DoneContractResult | undefined): string {
  if (!r) return label + ": missing";
  const details: string[] = [stateWord(r.state)];
  if (r.exitCode !== null) details.push("exit " + r.exitCode);
  if (r.at !== null) details.push(fmtClockSec(r.at));
  return label + ": " + details.join(" · ");
}

function criterionOutcome(c: DoneContractCriterion): "met" | "not met" | "inconclusive" {
  const base = c.baseline;
  const baseOk = c.evidence.kind === "artifact" ? base?.state === "exists" || base?.state === "absent" : base?.state === "pass" || base?.state === "fail";
  if (!baseOk || !base?.at || !c.result || c.result.state === "missing" || c.result.state === "error" || c.result.at === null) return "inconclusive";
  return c.result.state === "pass" ? "met" : "not met";
}

function CriterionRow({ criterion, onReplayEvent }: { criterion: DoneContractCriterion; onReplayEvent?: (seq: number) => void }) {
  const outcome = criterionOutcome(criterion);
  const evidence = criterion.evidence;
  return (
    <li className="rounded-lg border border-hairline bg-track p-3" data-testid="done-contract-criterion">
      <div className="flex items-start gap-2">
        {outcome === "met" ? (
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success-foreground" aria-hidden="true" />
        ) : outcome === "not met" ? (
          <XCircle className="mt-0.5 size-4 shrink-0 text-destructive-foreground" aria-hidden="true" />
        ) : (
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-icon" aria-hidden="true" />
        )}
        <span className="min-w-0 flex-1 text-sm leading-5 text-ink">{criterion.criterion}</span>
        <span className="shrink-0 font-mono text-xs leading-5 text-ink-3">{outcome}</span>
      </div>
      <div className="mt-2 space-y-1 pl-6 text-xs leading-5 text-ink-2">
        <div>
          <span className="text-ink-3">{evidence.kind === "artifact" ? "Artifact: " : "Check: "}</span>
          <code className="break-all rounded-sm bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
            {evidence.kind === "artifact" ? evidence.path : evidence.command}
          </code>
        </div>
        <div data-testid="done-contract-baseline" className="flex flex-wrap items-center gap-1">
          <span>{resultLine("Baseline", criterion.baseline)}</span>
          <ReplayLink seq={criterion.baseline?.eventSeq} label="Replay baseline" onClick={onReplayEvent} />
        </div>
        <div data-testid="done-contract-evidence" className="flex flex-wrap items-center gap-1">
          <span>{resultLine("Evidence", criterion.result)}</span>
          <ReplayLink seq={criterion.result?.eventSeq} label="Replay evidence" onClick={onReplayEvent} />
        </div>
      </div>
    </li>
  );
}

export function DoneContractBlock({
  contract,
  verified,
  onReplayEvent,
}: {
  contract: DoneContract;
  verified?: boolean;
  onReplayEvent?: (seq: number) => void;
}) {
  const invalidPlanNote = verified
    ? "The model's own check plan was unusable. The recorded check passed after the final edit."
    : "The model's own check plan was unusable, and the edit is applied.";
  return (
    <section className="space-y-3" aria-label="Done contract" data-testid="done-contract-block">
      <div>
        <h3 className="text-sm font-medium text-ink">Done contract</h3>
        <p className="mt-1.5 text-xs leading-5 text-ink-3">The user's request this proof answers:</p>
        <p className="mt-1 break-words text-sm leading-5 text-ink-2" data-testid="done-contract-request">
          “{contract.request}”
        </p>
      </div>
      {contract.invalid ? (
        <p className="rounded-lg border border-hairline bg-track p-3 text-sm leading-5 text-ink-2" data-testid="done-contract-note">
          {invalidPlanNote}
        </p>
      ) : (
        <ul className="space-y-2">
          {contract.criteria.map((c, i) => (
            <CriterionRow key={i} criterion={c} onReplayEvent={onReplayEvent} />
          ))}
        </ul>
      )}
    </section>
  );
}
