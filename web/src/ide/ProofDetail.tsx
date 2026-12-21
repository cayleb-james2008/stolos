import { useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, Copy, PencilLine, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Expandable, ExpandableContent, ExpandableTrigger } from "@/components/ui/expandable";
import type { Slots } from "@/chrome/FocusSheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import type { GateResult, ReceiptCheck } from "@/lib/types";
import { fmtClockSec } from "@/lib/format";
import { VerdictStamp } from "@/components/Marks";
import { DoneContractBlock } from "@/ide/DoneContractBlock";
import { ReplayLink } from "@/ide/ReplayLink";

const UNCHECKED_HEADING = "Edit applied, not checked yet";
const UNCHECKED_COPY = "The change is in place. No check has run since the edit.";
const INVALID_PLAN_HEADING = "Edit applied, check plan unusable";
const INVALID_PLAN_COPY = "The model's own check plan was unusable, and the edit is applied. Run a check to verify it.";
const NO_CHECK_FALLBACK = "No check command was found for this project.";

function tierWord(doorClass?: string): string {
  if (doorClass === "one-way") return "One-way";
  if (doorClass === "read-only") return "Read-only";
  if (doorClass === "reversible") return "Reversible";
  return "";
}

function approvalWord(approval?: string): string {
  if (approval === "auto_approval") return "auto-approved";
  if (approval === "batch_approval") return "approved for turn";
  if (approval === "user_approval") return "approved by you";
  return "";
}

function tierLine(item: { doorClass?: string; doorReason?: string; approval?: string }): string {
  const tier = tierWord(item.doorClass);
  if (!tier) return "";
  const how = approvalWord(item.approval);
  return tier + (how ? " · " + how : "") + (item.doorReason ? ": " + item.doorReason : "");
}

function CheckOutput({ passed, output }: { passed: boolean; output: string }) {
  const [open, setOpen] = useState(!passed);
  return (
    <div className="rounded-md border border-hairline bg-surface">
      <Expandable
        expandDirection="vertical"
        expandBehavior="push"
        expanded={open}
        onToggle={() => setOpen((v) => !v)}
        className="w-full"
      >
        {({ isExpanded }) => (
          <>
            <ExpandableTrigger aria-label="Check output" className="flex w-full items-center justify-between gap-2 px-2 py-1 text-left text-xs leading-4 text-ink-3 outline-none transition-colors duration-(--dur-reveal) hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue">
              <span>Check output</span>
              <ChevronDown className={cn("size-3.5 shrink-0 text-icon transition-transform", isExpanded && "rotate-180")} aria-hidden="true" />
            </ExpandableTrigger>
            <ExpandableContent preset="fade">
              <pre data-testid="check-output" className="max-h-40 overflow-auto whitespace-pre-wrap break-all px-2 pb-2 font-mono text-[11px] leading-4 text-ink-2">
                {output}
              </pre>
            </ExpandableContent>
          </>
        )}
      </Expandable>
    </div>
  );
}

function ChecksList({ checks, onReplayEvent }: { checks: ReceiptCheck[]; onReplayEvent?: (seq: number) => void }) {
  if (checks.length === 0) {
    return (
      <p className="mt-1.5 text-sm leading-5 text-ink-2">
        No check has been recorded yet. A test, build, lint, typecheck or script counts; reading files (cat, ls, git status) does not.
      </p>
    );
  }
  return (
    <ul className="mt-2 space-y-1.5">
      {checks.map((c, i) => (
        <li key={i} className="flex items-start gap-2">
          {c.passed ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success-foreground" aria-hidden="true" />
          ) : (
            <XCircle className="mt-0.5 size-4 shrink-0 text-destructive-foreground" aria-hidden="true" />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <code className="block break-all rounded-md bg-track px-1.5 py-0.5 font-mono text-xs leading-5 text-ink">
              {c.command}
            </code>
            {tierLine(c) ? (
              <span data-testid="check-tier" className="block text-xs leading-4 text-ink-3">
                {tierLine(c)}
              </span>
            ) : null}
            {c.outputTail ? <CheckOutput passed={c.passed} output={c.outputTail} /> : null}
            {onReplayEvent && (c.eventSeq !== undefined || c.approvalEventSeq !== undefined) ? (
              <div className="flex flex-wrap items-center gap-1">
                <ReplayLink seq={c.eventSeq} label="Replay check" onClick={onReplayEvent} />
                <ReplayLink seq={c.approvalEventSeq} label="Approval" onClick={onReplayEvent} />
              </div>
            ) : null}
          </div>
          <span className="shrink-0 pt-0.5 font-mono text-xs text-ink-2">
            {c.exitCode === null ? (c.passed ? "ok" : "fail") : "exit " + c.exitCode}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ProofDetail({
  slots,
  gate,
  quiet = false,
  interrupted = false,
  title,
  sessionId,
  turnId,
  onReplayEvent,
}: {
  slots: Slots;
  gate: GateResult | null;
  quiet?: boolean;
  interrupted?: boolean;
  title: string;
  sessionId?: string;
  turnId?: string;
  onReplayEvent?: (seq: number) => void;
}) {
  const S = slots;
  const replay = onReplayEvent
    ? (seq: number) => {
        S.dismiss?.();
        onReplayEvent(seq);
      }
    : undefined;
  const editCount = gate ? gate.edits.length : 0;
  const checkCount = gate ? gate.checks.length : 0;
  const unproven = Boolean(gate && gate.verdict === "UNPROVEN");
  const unchecked = Boolean(gate && (gate.verdict === "NEEDS_CHECK" || gate.verdict === "UNPROVEN") && editCount > 0);
  const invalidPlan = Boolean(gate?.done_contract?.invalid);

  const [checkInfo, setCheckInfo] = useState<{ loaded: boolean; available: boolean; commands: string[]; message?: string }>({
    loaded: false,
    available: false,
    commands: [],
  });
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkCommand, setCheckCommand] = useState("");

  useEffect(() => {
    if (!unchecked || !sessionId) {
      setCheckInfo({ loaded: false, available: false, commands: [] });
      setChecking(false);
      setCheckError(null);
      setCheckCommand("");
      return;
    }
    let alive = true;
    const query = turnId ? "?turnId=" + encodeURIComponent(turnId) : "";
    setCheckError(null);
    api<{ available?: boolean; commands?: unknown; message?: string }>(
      "/api/sessions/" + encodeURIComponent(sessionId) + "/check" + query,
    )
      .then((res) => {
        if (!alive) return;
        setCheckInfo({
          loaded: true,
          available: Boolean(res?.available),
          commands: Array.isArray(res?.commands) ? res.commands.map((c) => String(c)) : [],
          ...(typeof res?.message === "string" ? { message: res.message } : {}),
        });
      })
      .catch(() => {
        if (!alive) return;
        setCheckInfo({ loaded: true, available: false, commands: [], message: NO_CHECK_FALLBACK });
      });
    return () => {
      alive = false;
    };
  }, [unchecked, sessionId, turnId, gate?.at]);

  const runCheck = async () => {
    if (!sessionId || checking) return;
    setChecking(true);
    setCheckError(null);
    try {
      const custom = checkCommand.trim();
      const body: Record<string, unknown> = { ...(turnId ? { turnId } : {}) };
      if (custom) body.command = custom;
      const res = await api<{ ok?: boolean; message?: string }>(
        "/api/sessions/" + encodeURIComponent(sessionId) + "/check",
        { body },
      );
      if (res && res.ok === false) {
        setCheckInfo({
          loaded: true,
          available: false,
          commands: [],
          message: res.message || NO_CHECK_FALLBACK,
        });
      }
    } catch (e) {
      setCheckError(String((e as Error)?.message || e || "The check could not run."));
    } finally {
      setChecking(false);
    }
  };

  const askVerify = () => {
    if (!gate) return;
    const failed = [...gate.checks].reverse().find((c) => !c.passed);
    const failedCriterion = gate.done_contract?.criteria.find((c) => c.result?.state === "fail");
    const failedTarget = failedCriterion
      ? failedCriterion.evidence.kind === "check"
        ? failedCriterion.evidence.command
        : failedCriterion.evidence.path
      : failed?.command;
    const fixVerdict = gate.verdict === "FAILED" || gate.verdict === "CHECK_FAILED" || gate.verdict === "NOT VERIFIED";
    const text = fixVerdict
      ? "The check '" + (failedTarget || "last check") + "' failed. Fix the cause, re-run the done contract's exact checks, then run the broader checks."
      : "Verify the last change: run the project's checks and the done contract's exact checks after the final edit, then report the result.";
    window.dispatchEvent(new CustomEvent("fleet:ask-verify", { detail: text }));
  };

  const copyReceipt = () => {
    if (!gate) return;
    const clip = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (clip && clip.writeText) {
      void clip.writeText(gate.receiptText).then(
        () => toast("Receipt copied to the clipboard."),
        () => toast("Could not copy the receipt."),
      );
    } else {
      toast("Clipboard is not available here.");
    }
  };

  return (
    <div className="p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <S.Title className="text-title font-medium leading-7 text-ink">Proof</S.Title>
          <S.Sub className="mt-1 block truncate text-sm text-ink-2">{title}</S.Sub>
        </div>
        <S.Close />
      </div>

      <S.Desc className="mt-4 block">
        {gate ? (
          unproven ? (
            <p data-testid="unproven-proof" className="text-sm leading-5 text-ink-2">{gate.summary}</p>
          ) : unchecked ? (
            <div data-testid="unchecked-proof" className="rounded-lg border border-hairline bg-track p-3">
              <h2 className="text-sm font-medium leading-5 text-ink">{invalidPlan ? INVALID_PLAN_HEADING : UNCHECKED_HEADING}</h2>
              <p className="mt-1 text-sm leading-5 text-ink-2">{invalidPlan ? INVALID_PLAN_COPY : UNCHECKED_COPY}</p>
            </div>
          ) : (
            <div className="flex items-start gap-3">
              <VerdictStamp verdict={gate.verdict} size="lg" />
              <p className="min-w-0 flex-1 pt-0.5 text-sm leading-5 text-ink-2">{gate.summary}</p>
            </div>
          )
        ) : (
          <p className="text-sm leading-5 text-ink-2">
            {interrupted
              ? "The last turn was interrupted before a proof was written."
              : quiet
                ? "The gate decides when a turn ends. A run is verified only when a real check passes after its last edit."
                : "A turn is running. The proof is written when the turn ends."}
          </p>
        )}
      </S.Desc>

      {gate?.undo && !gate.undo.result && gate.undo.notRestorable.length ? (
        <div data-testid="proof-not-undoable" className="mt-4 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm leading-5 text-ink">
          <h2 className="text-sm font-medium leading-5 text-ink">Not undoable</h2>
          <ul className="mt-2 space-y-1">
            {gate.undo.notRestorable.map((item) => (
              <li key={item.path} className="break-all text-xs leading-5">
                <span className="font-mono">{item.path}</span> — {item.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {gate?.undo?.result ? (
        <div
          data-testid="proof-undo-result"
          className={
            "mt-4 rounded-lg border p-3 text-sm leading-5 " +
            (gate.undo.result.status === "undone" ? "border-hairline bg-track text-ink-2" : "border-warning/40 bg-warning/10 text-ink")
          }
        >
          <h2 className="text-sm font-medium leading-5 text-ink">
            {gate.undo.result.status === "undone" ? "Turn undone" : "Turn partially undone"}
          </h2>
          <p className="mt-1">{gate.undo.result.summary}</p>
          {gate.undo.result.notRestored.length ? (
            <ul className="mt-2 space-y-1">
              {gate.undo.result.notRestored.map((item) => (
                <li key={item.path} className="break-all text-xs leading-5">
                  Not restored: <span className="font-mono">{item.path}</span> — {item.reason}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {gate && unchecked ? (
        <div className="mt-4 space-y-2">
          {checking ? (
            <Button variant="default" size="sm" disabled aria-busy="true">
              Running check…
            </Button>
          ) : !sessionId ? null : !checkInfo.loaded ? (
            <span className="block text-xs leading-5 text-ink-3">Looking for a check command…</span>
          ) : checkInfo.available ? (
            <Button variant="default" size="sm" onClick={() => void runCheck()}>
              Run check
            </Button>
          ) : (
            <div className="space-y-1.5">
              <p data-testid="no-check-message" className="text-sm leading-5 text-ink-2">
                {checkInfo.message || NO_CHECK_FALLBACK}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  data-testid="check-command"
                  aria-label="Check command"
                  value={checkCommand}
                  onChange={(e) => setCheckCommand(e.target.value)}
                  placeholder="npm test"
                  className="h-8 max-w-64 font-mono text-xs"
                />
                <Button variant="default" size="sm" disabled={!checkCommand.trim()} onClick={() => void runCheck()}>
                  Run check
                </Button>
              </div>
            </div>
          )}
          {checkError ? (
            <p data-testid="check-error" className="text-sm leading-5 text-ink-2">
              {checkError}
            </p>
          ) : null}
          <div>
            <Button variant="outline" size="sm" onClick={askVerify}>
              Ask Fleet to verify
            </Button>
          </div>
        </div>
      ) : null}

      {gate &&
      (gate.verdict === "FAILED" || gate.verdict === "CHECK_FAILED" || gate.verdict === "NOT VERIFIED" || gate.verdict === "INCONCLUSIVE") ? (
        <div className="mt-4">
          <Button variant="default" size="sm" onClick={askVerify}>
            {gate.verdict === "FAILED" || gate.verdict === "CHECK_FAILED" || gate.verdict === "NOT VERIFIED" ? "Ask Fleet to fix and re-check" : "Ask Fleet to verify"}
          </Button>
        </div>
      ) : null}

      {gate ? (
        <div className="mt-5 space-y-5">
          {gate.done_contract ? (
            <DoneContractBlock contract={gate.done_contract} verified={gate.verdict === "VERIFIED"} onReplayEvent={replay} />
          ) : null}
          <div className="flex items-center gap-4 text-xs tabular-nums text-ink-3">
            <span>
              <span className="font-mono text-sm text-ink">{editCount}</span> {editCount === 1 ? "edit" : "edits"}
            </span>
            <span>
              <span className="font-mono text-sm text-ink">{checkCount}</span> {checkCount === 1 ? "check" : "checks"}
            </span>
            <span className="ml-auto font-mono">{fmtClockSec(gate.at)}</span>
          </div>
          {gate.evidenceEventIds?.length && replay ? (
            <div data-testid="proof-evidence-links" className="flex flex-wrap items-center gap-1 text-xs text-ink-3">
              <span className="mr-1">Replay evidence:</span>
              {gate.evidenceEventIds.map((seq) => (
                <ReplayLink key={seq} seq={seq} label={"Event #" + seq} onClick={replay} />
              ))}
            </div>
          ) : null}

          {gate.done_contract ? (
            <div className="rounded-lg border border-hairline bg-track p-3">
              <Expandable expandDirection="vertical" expandBehavior="push" className="w-full">
                {({ isExpanded }) => (
                  <>
                    <ExpandableTrigger className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1 text-left text-sm font-medium text-ink-2 outline-none transition-colors duration-(--dur-reveal) hover:bg-surface hover:text-ink active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue">
                      <span>Raw checks ({checkCount})</span>
                      <ChevronDown className={cn("size-4 shrink-0 text-icon transition-transform", isExpanded && "rotate-180")} aria-hidden="true" />
                    </ExpandableTrigger>
                    <ExpandableContent preset="fade">
                      <div className="pt-2"><ChecksList checks={gate.checks} onReplayEvent={replay} /></div>
                    </ExpandableContent>
                  </>
                )}
              </Expandable>
            </div>
          ) : (
            <div>
              <h3 className="text-sm font-medium text-ink">Checks</h3>
              <ChecksList checks={gate.checks} onReplayEvent={replay} />
            </div>
          )}

          {gate.readOnly?.length ? (
            <div>
              <h3 className="text-sm font-medium text-ink">Read-only steps</h3>
              <ul className="mt-2 space-y-1.5">
                {gate.readOnly.map((r, i) => (
                  <li key={i} className="min-w-0 space-y-1">
                    <code className="block break-all rounded-md bg-track px-1.5 py-0.5 font-mono text-xs leading-5 text-ink">
                      {r.command}
                    </code>
                    <span data-testid="read-only-tier" className="block text-xs leading-4 text-ink-3">
                      {tierLine(r) || "Read-only"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div>
            <h3 className="text-sm font-medium text-ink">Edits</h3>
            {gate.edits.length === 0 ? (
              <p className="mt-1.5 text-sm text-ink-2">No files were changed.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {gate.edits.map((e, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <PencilLine className="mt-0.5 size-4 shrink-0 text-icon" aria-hidden="true" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="block break-all font-mono text-xs leading-5 text-ink-2">
                        {e.path || e.kind || "edit"}
                        {e.path && gate.undo?.result?.restored.includes(e.path) ? " (restored)" : ""}
                      </span>
                      {tierLine(e) ? (
                        <span data-testid="edit-tier" className="block text-xs leading-4 text-ink-3">
                          {tierLine(e)}
                        </span>
                      ) : null}
                      {replay && (e.eventSeq !== undefined || e.approvalEventSeq !== undefined) ? (
                        <div className="flex flex-wrap items-center gap-1">
                          <ReplayLink seq={e.eventSeq} label="Replay edit" onClick={replay} />
                          <ReplayLink seq={e.approvalEventSeq} label="Approval" onClick={replay} />
                        </div>
                      ) : null}
                    </div>
                    <span className="shrink-0 pt-0.5 font-mono text-xs text-ink-3">{fmtClockSec(e.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-hairline bg-track p-3">
            <Expandable expandDirection="vertical" expandBehavior="push" className="w-full">
              {({ isExpanded }) => (
                <>
                  <ExpandableTrigger className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1 text-left text-sm font-medium text-ink-2 outline-none transition-colors duration-(--dur-reveal) hover:bg-surface hover:text-ink active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue">
                    <span>Raw receipt</span>
                    <ChevronDown className={cn("size-4 shrink-0 text-icon transition-transform", isExpanded && "rotate-180")} aria-hidden="true" />
                  </ExpandableTrigger>
                  <ExpandableContent preset="fade">
                    <div className="pt-2">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-xs text-ink-3">fleet-gate-receipt v1</span>
                        <Button variant="outline" size="xs" onClick={copyReceipt} className="bg-surface text-ink">
                          <Copy className="size-3.5" aria-hidden="true" />
                          Copy receipt
                        </Button>
                      </div>
                      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md border border-hairline bg-[var(--code-bg)] p-3 font-mono text-xs leading-5 text-ink-2">
                        {gate.receiptText}
                      </pre>
                    </div>
                  </ExpandableContent>
                </>
              )}
            </Expandable>
            <p className="mt-2 px-1 text-xs leading-5 text-ink-3">
              {gate.source === "rattle"
                ? "Decided by the Bazel-proved Rattle gate core" + (gate.coreHash ? " (" + gate.coreHash.slice(0, 8) + ")." : ".")
                : "Decided by the TypeScript mirror; the Rattle gate core is not built on this machine yet."}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
