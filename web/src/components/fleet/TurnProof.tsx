import { Suspense, useState, type ComponentType } from "react";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { FocusSheet, type Slots } from "@/chrome/FocusSheet";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { GateResult, TurnUndoResult } from "@/lib/types";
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
  const [undoBusy, setUndoBusy] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const undo = gate.undo;
  const undoResult = undo?.result;
  const canUndo = Boolean(undo && !undoResult && sessionId && turnId && (undo.files.length > 0 || undo.notRestorable.length > 0));
  const fileCount = undo?.files.length || 0;
  const fileLabel = fileCount + (fileCount === 1 ? " file" : " files");
  const blockedCount = undo?.notRestorable.length || 0;

  const undoThisTurn = async () => {
    if (!sessionId || !turnId) return;
    setUndoBusy(true);
    setUndoError(null);
    try {
      const res = await api<TurnUndoResult>(
        "/api/sessions/" + encodeURIComponent(sessionId) + "/turns/" + encodeURIComponent(turnId) + "/undo",
        { body: {} },
      );
      toast(res.summary);
    } catch (e) {
      const message = String((e as Error).message || e);
      setUndoError("Undo failed: " + message);
      toast("Undo failed: " + message);
    } finally {
      setUndoBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <FocusSheet
        thing={"turn-proof-" + id}
        radius={14}
        triggerClassName="block w-full rounded-xl border border-hairline bg-surface px-4 py-3 text-left outline-none transition-colors duration-(--dur-reveal) hover:border-ink-3 hover:bg-track/40 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
        trigger={
          <div data-testid="turn-proof" className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <VerdictStamp verdict={gate.verdict} />
            <span className="min-w-0 flex-1 truncate text-xs leading-5 text-ink-2">
              {undoResult
                ? undoResult.summary
                : unchecked
                  ? invalidPlan
                    ? "Edit applied; the model's check plan was unusable"
                    : "Edit applied, not checked yet"
                  : gate.summary}
            </span>
            <span className="shrink-0 font-mono text-xs tabular-nums text-ink-3">
              {edits} {edits === 1 ? "edit" : "edits"} / {checks} {checks === 1 ? "check" : "checks"}
            </span>
          </div>
        }
        body={(slots) => (<Suspense fallback={null}><RenderProof slots={slots} gate={gate} quiet interrupted={false} title="Turn proof" sessionId={sessionId} turnId={turnId} onReplayEvent={onReplayEvent} /></Suspense>)}
      />
      {undoResult ? (
        <div
          data-testid="turn-undo-result"
          className={
            "rounded-lg border px-3 py-2 text-xs leading-5 " +
            (undoResult.status === "undone"
              ? "border-hairline bg-track/40 text-ink-2"
              : "border-warning/40 bg-warning/10 text-ink")
          }
        >
          <span className="font-medium text-ink">
            {undoResult.status === "undone" ? "Turn undone" : "Turn partially undone"}
          </span>
          <span className="ml-2">{undoResult.summary}</span>
          {undoResult.notRestored.length ? (
            <ul className="mt-1 space-y-0.5">
              {undoResult.notRestored.map((item) => (
                <li key={item.path} className="break-all">
                  Not restored: <span className="font-mono">{item.path}</span> — {item.reason}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : canUndo ? (
        <div data-testid="turn-undo-control" className="flex flex-wrap items-center gap-2">
          <Button
            data-testid="undo-turn"
            variant="outline"
            size="xs"
            loading={undoBusy}
            disabled={undoBusy}
            onClick={() => void undoThisTurn()}
          >
            <Undo2 className="size-3.5" aria-hidden="true" />
            Undo this turn ({fileLabel})
          </Button>
          <span className="text-xs leading-5 text-ink-3">
            {fileCount > 0
              ? "Restores " + fileLabel + " to before this turn."
              : "No workspace files can be restored."}
            {blockedCount > 0
              ? " " + blockedCount + (blockedCount === 1 ? " change cannot be restored: " : " changes cannot be restored: ") +
                (undo?.notRestorable.map((n) => n.path).join(", ") || "")
              : ""}
          </span>
          {undoError ? <span className="text-xs leading-5 text-ink-2">{undoError}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
