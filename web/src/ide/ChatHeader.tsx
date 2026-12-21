import { lazy, Suspense } from "react";
import { Activity, FileDiff, FolderOpen, Search } from "lucide-react";
import { FocusSheet } from "@/chrome/FocusSheet";
import { Pill } from "@/components/kibo-ui/pill";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { maskHome, resolveHome } from "@/lib/format";
import { activePermission } from "@/lib/reduce";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { toolCommandOf, toolPathOf } from "@/lib/tools";
import type { AppState, ProjectRec, SessionRec } from "@/lib/types";
import { VerdictStamp } from "@/components/Marks";
const ProofDetail = lazy(() => import("./ProofDetail").then((m) => ({ default: m.ProofDetail })));
const RunChanges = lazy(() => import("./RunChanges").then((m) => ({ default: m.RunChanges })));
const RunSearch = lazy(() => import("./RunSearch").then((m) => ({ default: m.RunSearch })));
const WorkspaceFiles = lazy(() => import("./WorkspaceFiles").then((m) => ({ default: m.WorkspaceFiles })));
import { changesSummary, collectRunChanges } from "@/lib/changes";
import { permissionModeLabel, resolvePermissionMode } from "@/lib/permission-mode";

type Props = {
  state: AppState;
  session: SessionRec;
  project: ProjectRec | null;
  transcript: TranscriptState;
  onOpenSession?: (id: string) => void;
  onReplayEvent?: (seq: number) => void;
};

export function ChatHeader({ state, session, project, transcript, onOpenSession, onReplayEvent }: Props) {
  const home = resolveHome(state);
  const tools = transcript.toolOrder.map((id) => transcript.tools[id]).filter(Boolean);
  const lastTool = tools.length ? tools[tools.length - 1] : null;
  const perm = activePermission(transcript);
  const gate = transcript.gate;
  const policy = transcript.lastPolicy;
  const running = transcript.running;

  const editCount = gate ? gate.edits.length : 0;
  const checkCount = gate ? gate.checks.length : 0;

  const cfg = transcript.configOptions;
  const model = cfg.find((o) => o.id === "model")?.currentValue || session.model || "unknown model";
  const provider = cfg.find((o) => o.id === "provider")?.currentValue || session.provider || "provider";
  const modeLabel = permissionModeLabel(resolvePermissionMode(cfg, session));

  const used = transcript.usage.used;
  const size = transcript.usage.size;
  const pct = used !== null && size ? Math.min(100, Math.max(0, Math.round((used / size) * 100))) : 0;

  const verdict = gate ? gate.verdict : running ? "RUNNING" : null;
  const interrupted = !running && transcript.stopReason === "connection_lost";
  const unchecked = Boolean(gate && gate.verdict === "NEEDS_CHECK" && editCount > 0);
  const invalidPlan = Boolean(gate?.done_contract?.invalid);
  const summary = gate
    ? unchecked
      ? invalidPlan
        ? "The model's own check plan was unusable"
        : "Edit applied, not checked yet"
      : gate.summary
    : running
      ? "The proof lands when the turn ends."
      : interrupted
        ? "The last turn was interrupted before a proof was written."
        : transcript.items.length
          ? "No proof from the last turn yet. Run a check after editing."
          : "No proof yet. Send a goal to start.";

  let statusLabel = "Idle";
  let statusVariant: "success" | "warning" | "error" | "info" | "secondary" = "secondary";
  let statusText = "Nothing needs you";
  if (transcript.error && !running && !perm) {
    statusLabel = "Error";
    statusVariant = "error";
    statusText = transcript.error.slice(0, 90);
  } else if (perm) {
    statusLabel = "Needs you";
    statusVariant = "warning";
    statusText = "Approval is waiting";
  } else if (running) {
    statusLabel = "Running";
    statusVariant = "info";
    statusText = "Fleet is working";
  } else if (interrupted) {
    statusLabel = "Interrupted";
    statusVariant = "warning";
    statusText = "The engine disconnected before the turn finished";
  }

  const lastAgent = [...transcript.items].reverse().find((it) => it.kind === "message" && it.role === "agent") as
    | { text: string }
    | undefined;
  let activity = "No activity yet";
  if (running) {
    activity = lastTool ? "Working on " + (lastTool.name || "a tool") : "Thinking about the request";
  } else if (lastTool) {
    const detail = toolCommandOf(lastTool.rawInput) || toolPathOf(lastTool.rawInput);
    activity = (lastTool.status === "failed" ? "Last step failed: " : "Last step: ") + (lastTool.name || "tool") + (detail ? " " + detail.slice(0, 64) : "");
  } else if (lastAgent && lastAgent.text) {
    const flat = lastAgent.text.replace(/\s+/g, " ").trim();
    activity = flat.length > 76 ? flat.slice(0, 74) + "…" : flat;
  }

  const title = transcript.title || session.title || "Untitled run";
  const changes = collectRunChanges(transcript);
  const hasContract = Boolean(transcript.done_contract);

  return (
    <header className="shrink-0 border-b border-hairline bg-board px-4 py-4 sm:px-6 max-sm:px-3 max-sm:py-2" aria-label="Run proof">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 max-sm:grid max-sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] max-sm:items-center max-sm:gap-x-2 max-sm:gap-y-1">
        <div className="min-w-0 flex-1 basis-[320px] max-sm:contents">
          <div className="min-w-0 max-sm:contents">
            {project ? (
              <FocusSheet
                thing={"files-" + session.id}
                radius={8}
                triggerClassName="inline-flex max-w-full items-center gap-2 rounded-md px-2 py-1 -ml-2 text-xs leading-4 text-ink-3 outline-none transition-colors duration-(--dur-reveal) hover:bg-track hover:text-ink active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue max-sm:col-start-1 max-sm:row-start-1 max-sm:min-w-0 max-sm:w-full max-sm:ml-0 max-sm:px-1"
                trigger={
                  <>
                    <FolderOpen className="size-4 shrink-0 max-sm:size-3.5" aria-hidden="true" />
                    <span className="sr-only">Browse workspace files: </span>
                    <span className="truncate font-mono">{project.name}</span>
                    <span className="text-icon" aria-hidden="true">/</span>
                    <span className="max-w-[220px] truncate font-mono max-sm:max-w-[72px]">{maskHome(project.path, home)}</span>
                  </>
                }
                body={(slots) => (
                  <Suspense fallback={null}>
                    <WorkspaceFiles
                      slots={slots}
                      projectId={project.id}
                      projectName={project.name}
                      projectPath={project.path}
                      home={home}
                    />
                  </Suspense>
                )}
              />
            ) : (
              <div className="flex items-center gap-2 text-xs text-ink-3 max-sm:shrink-0">
                <FolderOpen className="size-4 shrink-0 max-sm:size-3.5" aria-hidden="true" />
                <span className="truncate">Workspace</span>
              </div>
            )}
            <h1 data-answers="1" className="mt-1 truncate text-[18px] font-medium leading-7 text-ink max-sm:col-span-2 max-sm:row-start-2 max-sm:mt-0 max-sm:min-w-0 max-sm:text-[15px] max-sm:leading-5">{title}</h1>
            {transcript.done_contract ? (
              <div
                data-testid="done-contract"
                className="mt-1 flex min-w-0 items-center gap-1.5 text-xs leading-5 text-ink-3 max-sm:col-span-2 max-sm:row-start-3 max-sm:mt-0"
              >
                <span className="shrink-0 font-medium text-ink-2">Done contract</span>
                <span className="min-w-0 flex-1 truncate">{transcript.done_contract.request}</span>
                <span className="shrink-0 font-mono">{transcript.done_contract.criteria.length} criteria</span>
              </div>
            ) : null}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 max-sm:contents">
            <div className="flex items-center gap-2 max-sm:contents">
              <Pill data-answers="2" variant={statusVariant} className="min-h-6 py-1 text-xs max-sm:col-start-2 max-sm:row-start-1 max-sm:shrink-0 max-sm:justify-self-end">
                {statusLabel}
              </Pill>
              <span className={"text-sm text-ink-2 max-sm:col-start-1 max-sm:min-w-0 max-sm:truncate max-sm:text-xs max-sm:leading-4 " + (hasContract ? "max-sm:row-start-4" : "max-sm:row-start-3")}>{statusText}</span>
            </div>
            <span className="hidden h-4 w-px bg-hairline sm:inline-block" aria-hidden="true" />
            <div data-answers="3" className={"flex min-w-0 items-center gap-2 text-sm text-ink-2 max-sm:col-start-2 max-sm:max-w-full max-sm:min-w-0 max-sm:justify-self-end max-sm:gap-1 max-sm:text-xs max-sm:leading-4 " + (hasContract ? "max-sm:row-start-4" : "max-sm:row-start-3")}>
              <Activity className="size-4 shrink-0 text-icon max-sm:size-3.5" aria-hidden="true" />
              {running ? (
                <TextShimmer as="span" className="text-sm max-sm:min-w-0 max-sm:truncate max-sm:text-xs max-sm:leading-4">
                  {activity}
                </TextShimmer>
              ) : (
                <span className="max-w-[48ch] truncate max-sm:min-w-0 max-sm:max-w-none max-sm:text-xs max-sm:leading-4">{activity}</span>
              )}
            </div>
          </div>

          <div data-answers="5" className={"mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-ink-3 max-sm:col-span-2 max-sm:mt-0 max-sm:gap-x-1 max-sm:gap-y-0.5 max-sm:leading-4 " + (hasContract ? "max-sm:row-start-5" : "max-sm:row-start-4")}>
            <span className="font-mono text-ink-2">{model}</span>
            <span className={policy ? "max-sm:hidden" : undefined}>on {provider}</span>
            <span>{modeLabel} mode</span>
            <span className={policy ? "max-sm:hidden" : undefined}>{pct}% context</span>
            <span className={policy ? "max-sm:hidden" : undefined}>{state.skills.length} skills</span>
            {policy ? (
              <span
                data-testid="policy-label"
                title={
                  policy.source === "rattle"
                    ? "Permission policy: Rattle core" + (policy.policyHash ? " (" + policy.policyHash + ")" : "")
                    : "Permission policy: TypeScript mirror"
                }
                className="inline-flex max-w-full min-w-0 items-center"
              >
                <span className="truncate">
                  {"Policy: " + (policy.source === "rattle" ? "Rattle core" + (policy.policyHash ? " · " + policy.policyHash.slice(0, 8) : "") : "mirror")}
                </span>
              </span>
            ) : null}
            {changes.length > 0 ? (
              <FocusSheet
                thing={"changes-" + session.id}
                radius={8}
                triggerClassName="inline-flex items-center rounded-md px-1 py-0.5 text-xs text-ink-2 outline-none transition-colors duration-(--dur-reveal) hover:bg-track hover:text-ink active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue max-sm:min-h-6 max-sm:min-w-6 max-sm:justify-center max-sm:px-1 max-sm:py-1"
                trigger={
                  <span data-testid="run-changes-trigger" className="inline-flex items-center gap-1">
                    <FileDiff className="size-3.5 shrink-0 text-icon" aria-hidden="true" />
                    <span className="max-sm:sr-only">{changesSummary(changes)}</span>
                  </span>
                }
                body={(slots) => (<Suspense fallback={null}><RunChanges slots={slots} transcript={transcript} title={title} sessionId={session.id} /></Suspense>)}
              />
            ) : null}
            <FocusSheet
              thing={"search-" + session.id}
              radius={8}
              triggerClassName="inline-flex items-center rounded-md px-1 py-0.5 text-xs text-ink-2 outline-none transition-colors duration-(--dur-reveal) hover:bg-track hover:text-ink active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue max-sm:min-h-6 max-sm:min-w-6 max-sm:justify-center max-sm:px-1 max-sm:py-1"
              trigger={
                <span data-testid="run-search-trigger" className="inline-flex items-center gap-1">
                  <Search className="size-3.5 shrink-0 text-icon" aria-hidden="true" />
                  <span className="max-sm:sr-only">Search</span>
                </span>
              }
              body={(slots) => (<Suspense fallback={null}><RunSearch slots={slots} transcript={transcript} title={title} projects={state.projects} onOpenSession={onOpenSession} /></Suspense>)}
            />
          </div>
        </div>

        <FocusSheet
          thing={"proof-" + session.id}
          radius={14}
          triggerClassName={"block w-full rounded-xl border border-hairline bg-surface px-4 py-3 text-left outline-none transition-colors duration-(--dur-reveal) hover:border-ink-3 hover:bg-track/40 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue sm:w-auto sm:max-w-[296px] max-sm:col-span-2 max-sm:flex max-sm:w-full max-sm:items-center max-sm:rounded-md max-sm:px-2 max-sm:py-1 " + (hasContract ? "max-sm:row-start-6" : "max-sm:row-start-5")}
          trigger={
            <div data-answers="4" className="flex flex-col gap-1 max-sm:w-full max-sm:min-w-0 max-sm:flex-row max-sm:items-center max-sm:gap-2">
              <div className="flex items-center justify-between gap-3 max-sm:contents">
                <VerdictStamp verdict={verdict} />
                <span className="text-xs font-medium text-ink-3 max-sm:hidden">Proof</span>
              </div>
              <span className="line-clamp-1 text-xs leading-5 text-ink-2 max-sm:min-w-0 max-sm:flex-1 max-sm:truncate max-sm:leading-4">{summary}</span>
              {gate ? (
                <span className="text-xs leading-5 tabular-nums text-ink-3 max-sm:shrink-0 max-sm:leading-4 max-sm:whitespace-nowrap">
                  <span className="font-mono text-ink-2">{editCount}</span> {editCount === 1 ? "edit" : "edits"}
                  <span className="mx-1.5 text-icon" aria-hidden="true">/</span>
                  <span className="font-mono text-ink-2">{checkCount}</span> {checkCount === 1 ? "check" : "checks"}
                </span>
              ) : null}
            </div>
          }
          body={(slots) => (
            <Suspense fallback={null}>
              <ProofDetail
                slots={slots}
                gate={gate}
                quiet={!running}
                interrupted={interrupted}
                title={title}
                sessionId={session.id}
                turnId={transcript.turnId || undefined}
                onReplayEvent={onReplayEvent}
              />
            </Suspense>
          )}
        />
      </div>
    </header>
  );
}
