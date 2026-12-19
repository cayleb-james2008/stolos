import { Activity, CheckCircle2, Copy, PencilLine, XCircle } from "lucide-react";
import { toast } from "sonner";
import { FocusSheet, type Slots } from "@/chrome/FocusSheet";
import { Button } from "@/components/ui/button";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { Pill } from "@/components/kibo-ui/pill";
import { ProgressCircle } from "@/components/ProgressCircle/ProgressCircle";
import type { AppState, GateResult, ProjectRec, SessionRec } from "@/lib/types";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { activePermission } from "@/lib/reduce";
import { basename, fmtClockSec, fmtNum } from "@/lib/format";
import { toolCommandOf, toolPathOf } from "@/lib/tools";
import { VerdictStamp } from "./Marks";

type Props = {
  state: AppState;
  session: SessionRec;
  project: ProjectRec | null;
  transcript: TranscriptState;
};

function ProofBody({
  slots,
  gate,
  quiet,
  editCount,
  checkCount,
  title,
  onCopy,
}: {
  slots: Slots;
  gate: GateResult | null;
  quiet: boolean;
  editCount: number;
  checkCount: number;
  title: string;
  onCopy: () => void;
}) {
  const S = slots;
  return (
    <div className="p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <S.Title className="text-title font-medium leading-7 text-ink">Proof</S.Title>
          <S.Sub className="mt-1 block truncate text-sm text-ink-2">{title}</S.Sub>
        </div>
        <S.Close />
      </div>

      <S.Desc className="mt-4 block">
        {gate ? (
          <div className="flex items-start gap-3">
            <VerdictStamp verdict={gate.verdict} size="lg" className="-rotate-2" />
            <p className="min-w-0 flex-1 pt-0.5 text-sm leading-5 text-ink-2">{gate.summary}</p>
          </div>
        ) : (
          <p className="text-sm leading-5 text-ink-2">
            {quiet
              ? "The gate decides when a turn ends. A run is verified only when a real check passes after its last edit."
              : "A turn is running. The proof is written when the turn ends."}
          </p>
        )}
      </S.Desc>

      {gate ? (
        <div className="mt-5 space-y-5">
          <div className="flex items-center gap-4 text-xs text-ink-3">
            <span>
              <span className="font-mono text-sm text-ink">{editCount}</span> edits
            </span>
            <span>
              <span className="font-mono text-sm text-ink">{checkCount}</span> checks
            </span>
            <span className="ml-auto font-mono">{fmtClockSec(gate.at)}</span>
          </div>

          <div>
            <h3 className="text-sm font-medium text-ink">Checks</h3>
            {gate.checks.length === 0 ? (
              <p className="mt-1.5 text-sm text-ink-2">No check has been recorded yet.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {gate.checks.map((c, i) => (
                  <li key={i} className="flex items-start gap-2">
                    {c.passed ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success-foreground" aria-hidden="true" />
                    ) : (
                      <XCircle className="mt-0.5 size-4 shrink-0 text-destructive-foreground" aria-hidden="true" />
                    )}
                    <code className="min-w-0 flex-1 break-all rounded-md bg-board px-1.5 py-0.5 font-mono text-xs leading-5 text-ink">
                      {c.command}
                    </code>
                    <span className="shrink-0 pt-0.5 font-mono text-xs text-ink-2">
                      {c.exitCode === null ? (c.passed ? "ok" : "fail") : "exit " + c.exitCode}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="text-sm font-medium text-ink">Edits</h3>
            {gate.edits.length === 0 ? (
              <p className="mt-1.5 text-sm text-ink-2">No files were changed.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {gate.edits.map((e, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <PencilLine className="mt-0.5 size-4 shrink-0 text-icon" aria-hidden="true" />
                    <span className="min-w-0 flex-1 break-all font-mono text-xs leading-5 text-ink-2">{e.path || e.kind || "edit"}</span>
                    <span className="shrink-0 pt-0.5 font-mono text-xs text-ink-3">{fmtClockSec(e.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-ink">Receipt</h3>
              <Button variant="outline" size="xs" onClick={onCopy}>
                <Copy className="size-3.5" aria-hidden="true" />
                Copy receipt
              </Button>
            </div>
            <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-hairline bg-board p-3 font-mono text-xs leading-5 text-ink-2">
              {gate.receiptText}
            </pre>
            <p className="mt-2 text-xs leading-5 text-ink-3">
              {gate.source === "rattle"
                ? "Decided by the Rattle-built gate core" + (gate.coreHash ? " (" + gate.coreHash.slice(0, 8) + ")." : ".")
                : "Decided by the TypeScript mirror; the Rattle gate core is not built on this machine yet."}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ProofBand({ state, session, project, transcript }: Props) {
  const tools = transcript.toolOrder.map((id) => transcript.tools[id]).filter(Boolean);
  const lastTool = tools.length ? tools[tools.length - 1] : null;
  const perm = activePermission(transcript);
  const gate = transcript.gate;
  const running = transcript.running;

  const editCount = gate ? gate.edits.length : tools.filter((t) => ["edit", "delete", "move"].includes(t.kind || "")).length;
  const checkCount = gate ? gate.checks.length : tools.filter((t) => t.kind === "execute").length;

  const cfg = transcript.configOptions;
  const model = cfg.find((o) => o.id === "model")?.currentValue || session.model || "unknown model";
  const provider = cfg.find((o) => o.id === "provider")?.currentValue || session.provider || "provider";
  const mode = cfg.find((o) => o.id === "mode")?.currentValue || session.mode || "ask";
  const modeLabel = mode === "full-access" ? "full access" : mode;

  const used = transcript.usage.used;
  const size = transcript.usage.size;
  const pct = used !== null && size ? Math.min(100, Math.max(0, Math.round((used / size) * 100))) : 0;

  const verdict = gate ? gate.verdict : running ? "RUNNING" : null;
  const summary = gate ? gate.summary : running ? "The proof lands when the turn ends." : "No proof yet. Send a goal to start.";

  let statusLabel = "Idle";
  let statusVariant: "success" | "warning" | "error" | "info" | "secondary" = "secondary";
  let statusText = "Nothing needs you.";
  if (transcript.error && !running && !perm) {
    statusLabel = "Error";
    statusVariant = "error";
    statusText = transcript.error.slice(0, 90);
  } else if (perm) {
    statusLabel = "Needs you";
    statusVariant = "warning";
    statusText = "Approve the pending action to continue.";
  } else if (running) {
    statusLabel = "Running";
    statusVariant = "info";
    statusText = "Fleet is working on the request.";
  }

  const lastAgent = [...transcript.items].reverse().find((it) => it.kind === "message" && it.role === "agent") as
    | { text: string }
    | undefined;
  let activity = "No activity yet.";
  if (running) {
    activity = lastTool ? "Working on " + (lastTool.name || "a tool") : "Thinking about the request";
  } else if (lastTool) {
    const detail = toolCommandOf(lastTool.rawInput) || toolPathOf(lastTool.rawInput);
    activity = (lastTool.status === "failed" ? "Last step failed: " : "Last step: ") + (lastTool.name || "tool") + (detail ? " " + detail.slice(0, 64) : "");
  } else if (lastAgent && lastAgent.text) {
    const flat = lastAgent.text.replace(/\s+/g, " ").trim();
    activity = flat.length > 76 ? flat.slice(0, 74) + "…" : flat;
  }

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

  const title = transcript.title || session.title || "Untitled run";

  return (
    <section className="mx-auto w-full max-w-[860px] shrink-0 border-b border-hairline bg-canvas px-4 sm:px-8" aria-label="Run proof">
      <div className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_308px] sm:gap-5">
        <div className="min-w-0 space-y-2.5">
          <div data-answers="1" className="min-w-0">
            <div className="text-xs text-ink-3">{project?.name || "Workspace"}</div>
            <h1 className="truncate text-title font-medium leading-7 text-ink">{title}</h1>
          </div>

          <div data-answers="2" className="flex flex-wrap items-center gap-2">
            <Pill variant={statusVariant} className="min-h-6 py-0.5 text-xs">
              {statusLabel}
            </Pill>
            <span className="text-sm text-ink-2">{statusText}</span>
          </div>

          <div data-answers="3" className="flex items-center gap-2 text-sm text-ink-2">
            <Activity className="size-4 shrink-0 text-icon" aria-hidden="true" />
            {running ? (
              <TextShimmer as="span" className="text-sm">
                {activity}
              </TextShimmer>
            ) : (
              <span className="min-w-0 break-words">{activity}</span>
            )}
          </div>

          <div data-answers="5" className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-3">
            <span className="inline-flex items-center gap-1.5">
              <ProgressCircle value={pct} max={100} radius={13} strokeWidth={3} showAnimation={false} aria-label="Context window used">
                <span className="font-mono text-xs text-ink">{pct}%</span>
              </ProgressCircle>
              context
            </span>
            <span>{fmtNum(used)} of {fmtNum(size)} tokens</span>
            <span>
              <span className="font-mono text-ink-2">{model}</span> on {provider}
            </span>
            <span>{modeLabel} mode</span>
            <span>{state.skills.length} skills</span>
          </div>
        </div>

        <div className="min-w-0 sm:justify-self-end">
          <FocusSheet
            thing={"proof-" + session.id}
            radius={14}
            triggerClassName="block w-full rounded-xl border border-hairline bg-surface px-3.5 py-3 text-left outline-none transition-[background-color,border-color,transform] duration-(--dur-reveal) hover:border-ink-3 hover:bg-board active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-blue focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
            trigger={
              <div data-answers="4" className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <VerdictStamp verdict={verdict} />
                  <span className="text-xs text-ink-3">Open proof</span>
                </div>
                <p className="text-xs leading-5 text-ink-2">{summary}</p>
                <div className="flex items-center gap-3 text-xs text-ink-3">
                  <span>
                    <span className="font-mono text-sm text-ink">{editCount}</span> edits
                  </span>
                  <span>
                    <span className="font-mono text-sm text-ink">{checkCount}</span> checks
                  </span>
                  {gate ? <span className="ml-auto font-mono">{fmtClockSec(gate.at)}</span> : null}
                </div>
              </div>
            }
            body={(slots) => (
              <ProofBody
                slots={slots}
                gate={gate}
                quiet={!running}
                editCount={editCount}
                checkCount={checkCount}
                title={title}
                onCopy={copyReceipt}
              />
            )}
          />
        </div>
      </div>
    </section>
  );
}
