import { Activity, CheckCircle2, ChevronDown, Copy, FolderOpen, PencilLine, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Expandable, ExpandableContent, ExpandableTrigger } from "@/components/ui/expandable";
import { FocusSheet, type Slots } from "@/chrome/FocusSheet";
import { Button } from "@/components/ui/button";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { Pill } from "@/components/kibo-ui/pill";
import { cn } from "@/lib/utils";
import type { AppState, GateResult, ProjectRec, SessionRec } from "@/lib/types";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { activePermission } from "@/lib/reduce";
import { fmtClockSec, maskHome, resolveHome } from "@/lib/format";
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
  interrupted,
  editCount,
  checkCount,
  title,
  onCopy,
}: {
  slots: Slots;
  gate: GateResult | null;
  quiet: boolean;
  interrupted: boolean;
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
          <S.Title className="text-title font-semibold leading-7 text-ink">Proof</S.Title>
          <S.Sub className="mt-1 block truncate text-sm text-ink-2">{title}</S.Sub>
        </div>
        <S.Close />
      </div>

      <S.Desc className="mt-4 block">
        {gate ? (
          <div className="flex items-start gap-3">
            <VerdictStamp verdict={gate.verdict} size="lg" />
            <p className="min-w-0 flex-1 pt-0.5 text-sm leading-5 text-ink-2">{gate.summary}</p>
          </div>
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

      {gate ? (
        <div className="mt-5 space-y-5">
          <div className="flex items-center gap-4 text-xs text-ink-3">
            <span>
              <span className="font-mono text-sm text-ink">{editCount}</span> {editCount === 1 ? "edit" : "edits"}
            </span>
            <span>
              <span className="font-mono text-sm text-ink">{checkCount}</span> {checkCount === 1 ? "check" : "checks"}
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
                    <code className="min-w-0 flex-1 break-all rounded-md bg-track px-1.5 py-0.5 font-mono text-xs leading-5 text-ink">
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
                        <Button variant="outline" size="xs" onClick={onCopy} className="bg-surface text-ink">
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
                ? "Decided by the Rattle-built gate core" + (gate.coreHash ? " (" + gate.coreHash.slice(0, 8) + ")." : ".")
                : "Decided by the TypeScript mirror; the Rattle gate core is not built on this machine yet."}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ChatHeader({ state, session, project, transcript }: Props) {
  const home = resolveHome(state);
  const tools = transcript.toolOrder.map((id) => transcript.tools[id]).filter(Boolean);
  const lastTool = tools.length ? tools[tools.length - 1] : null;
  const perm = activePermission(transcript);
  const gate = transcript.gate;
  const running = transcript.running;

  const editCount = gate ? gate.edits.length : 0;
  const checkCount = gate ? gate.checks.length : 0;

  const cfg = transcript.configOptions;
  const model = cfg.find((o) => o.id === "model")?.currentValue || session.model || "unknown model";
  const provider = cfg.find((o) => o.id === "provider")?.currentValue || session.provider || "provider";
  const mode = cfg.find((o) => o.id === "mode")?.currentValue || session.mode || "ask";
  const modeLabel = mode === "full-access" ? "full access" : mode;

  const used = transcript.usage.used;
  const size = transcript.usage.size;
  const pct = used !== null && size ? Math.min(100, Math.max(0, Math.round((used / size) * 100))) : 0;

  const verdict = gate ? gate.verdict : running ? "RUNNING" : null;
  const interrupted = !running && transcript.stopReason === "connection_lost";
  const summary = gate
    ? gate.summary
    : running
      ? "The proof lands when the turn ends."
      : interrupted
        ? "The last turn was interrupted before a proof was written."
        : transcript.items.length
          ? "No proof from the last turn yet. Run a check after editing."
          : "No proof yet. Send a goal to start.";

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
    statusText = "Approval is waiting.";
  } else if (running) {
    statusLabel = "Running";
    statusVariant = "info";
    statusText = "Fleet is working.";
  } else if (interrupted) {
    statusLabel = "Interrupted";
    statusVariant = "warning";
    statusText = "The engine disconnected before the turn finished.";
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
    <header className="shrink-0 border-b border-hairline bg-board px-4 pb-3.5 pt-3.5 sm:px-6" aria-label="Run proof">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-[320px]">
          <div data-answers="1" className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-ink-3">
              <FolderOpen className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate font-mono">{project?.name || "Workspace"}</span>
              <span className="text-icon" aria-hidden="true">/</span>
              <span className="max-w-[220px] truncate font-mono">{maskHome(project?.path || "", home)}</span>
            </div>
            <h1 className="mt-1 truncate text-[19px] font-semibold leading-7 tracking-[-0.01em] text-ink">{title}</h1>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <div data-answers="2" className="flex items-center gap-2">
              <Pill variant={statusVariant} className="min-h-6 py-0.5 text-xs">
                {statusLabel}
              </Pill>
              <span className="text-sm text-ink-2">{statusText}</span>
            </div>
            <span className="hidden h-4 w-px bg-hairline sm:inline-block" aria-hidden="true" />
            <div data-answers="3" className="flex min-w-0 items-center gap-1.5 text-sm text-ink-2">
              <Activity className="size-4 shrink-0 text-icon" aria-hidden="true" />
              {running ? (
                <TextShimmer as="span" className="text-sm">
                  {activity}
                </TextShimmer>
              ) : (
                <span className="max-w-[48ch] truncate">{activity}</span>
              )}
            </div>
          </div>

          <div data-answers="5" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
            <span className="font-mono text-ink-2">{model}</span>
            <span>on {provider}</span>
            <span>{modeLabel} mode</span>
            <span>{pct}% context</span>
            <span>{state.skills.length} skills</span>
          </div>
        </div>

        <FocusSheet
          thing={"proof-" + session.id}
          radius={12}
          triggerClassName="block w-full rounded-lg border border-hairline bg-surface px-3 py-2 text-left outline-none transition-colors duration-(--dur-reveal) hover:border-ink-3 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue sm:w-auto sm:max-w-[300px]"
          trigger={
            <div data-answers="4" className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-3">
                <VerdictStamp verdict={verdict} />
                <span className="text-xs text-ink-3">Proof</span>
              </div>
              <span className="line-clamp-1 text-xs leading-5 text-ink-2">{summary}</span>
              {gate ? (
                <span className="text-xs leading-5 text-ink-3">
                  <span className="font-mono text-ink-2">{editCount}</span> {editCount === 1 ? "edit" : "edits"}
                  <span className="mx-1.5 text-icon" aria-hidden="true">/</span>
                  <span className="font-mono text-ink-2">{checkCount}</span> {checkCount === 1 ? "check" : "checks"}
                </span>
              ) : null}
            </div>
          }
          body={(slots) => (
            <ProofBody
              slots={slots}
              gate={gate}
              quiet={!running}
              interrupted={interrupted}
              editCount={editCount}
              checkCount={checkCount}
              title={title}
              onCopy={copyReceipt}
            />
          )}
        />
      </div>
    </header>
  );
}
