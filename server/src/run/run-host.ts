import fs from "node:fs";
import type { FleetEvent, SessionRec } from "../types.ts";
import type { FileChange } from "../snapshots.ts";
import type { Agent } from "./agent.ts";
import type { PromptImage } from "../types.ts";
import type { Asks } from "./asks.ts";
import type { Delivery } from "./delivery.ts";
import type { Outside } from "./outside.ts";
import { askCheck, type TurnGrant } from "./permission.ts";
import { boxOf } from "./launch.ts";
import { modeOf } from "./mode.ts";
import { besideLine, type About } from "./folders.ts";
import type { Turn, TurnHost } from "./turn.ts";
import { commandOf, exitOf, isShell, type CardChange } from "./cards.ts";
import { looksLikeCheck } from "../checks.ts";
import { pastChecks, refusedCommands } from "./history.ts";
import type { Shared } from "./shared.ts";
import { logEnded, logOpened } from "../picker-log.ts";
import { rememberTurn, reviewRequest } from "./crew.ts";
import { fireHook } from "./hooks.ts";
import { SwarmBoard } from "./swarm-board.ts";
import { executeWrapUp, hasWrapUpInLog, type WrapUpCheck } from "./wrap-up.ts";
import { canIsolateWorktree, createWorktree } from "./worktrees.ts";
import type { CheckFact } from "./proof.ts";

/** Forward a finished or started shell check card into the active turn's Evidence. */
export function recordCardEvidence(turn: Turn | null, { tool, started, finished, output }: CardChange): void {
  if (!turn || !isShell(tool)) return;
  const command = commandOf(tool);
  if (!command || !looksLikeCheck(command)) return;
  if (started) turn.evidence.commandStarted(tool.toolCallId);
  if (finished) {
    const exit = exitOf(tool);
    if (exit !== null) turn.evidence.commandFinished(tool.toolCallId, command, exit, output);
  }
}

/** Queue or send a mid-turn steer message to the live engine. */
export function sendSteerToEngine(
  turn: Turn,
  agent: Agent,
  delivery: Delivery,
  phase: string,
  sent: string,
  id: string,
  images: PromptImage[] = [],
): void {
  const engine = agent.engine;
  turn.added.as(id, sent);
  // A picture an engine cannot take in the middle of its work waits, and goes out when that work ends.
  if (!turn.begun || phase !== "working" || !engine?.alive || !engine.steering || (images.length && !engine.takesPictures)) {
    turn.queue(sent, id, images);
    return;
  }
  delivery.steers.push(
    engine.steer(sent, 0, images).then(
      (how) => (how === "dropped" ? turn.queue(sent, id, images) : turn.taken(sent, id, images)),
      // The engine's turn ended before it took the message: it goes out as the next prompt.
      () => turn.queue(sent, id, images),
    ),
  );
}

/** Mirror tool, helper, result and turn-end events into the picker and practice logs. */
export function recordRunEvent(
  shared: Shared,
  sessionId: string,
  type: string,
  data: Record<string, unknown>,
  onHelper: () => void,
): void {
  const dir = (shared.store as Shared["store"] | undefined)?.dir;
  if (!dir) return;
  try {
    if (type === "tool.call") logOpened(dir, sessionId, data.tool);
    else if (type === "helper") {
      onHelper();
      const h = (data.helper ?? data) as Record<string, unknown>;
      const name = String(h?.agent ?? h?.name ?? "");
      logOpened(dir, sessionId, data.helper, name);
      if (name) {
        new SwarmBoard(dir).upsertMember(sessionId, {
          name,
          role: String(h?.role ?? "helper"),
          state: (h?.state as any) || "working",
          ...(typeof h?.model === "string" ? { model: h.model } : {}),
          ...(typeof h?.worktreeBranch === "string" ? { worktree: h.worktreeBranch } : {}),
        });
      }
    } else if (type === "result") {
      logEnded(dir, { sessionId, turnId: String(data.turnId ?? ""), word: String(data.word ?? ""), line: typeof data.line === "string" ? data.line : undefined });
      const rec = shared.store.getSession(sessionId);
      if (rec && !rec.practice) shared.learned.result(sessionId, data.word === "VERIFIED" || data.word === "ANSWERED");
    } else if (type === "turn.ended") {
      logEnded(dir, { sessionId, turnId: String(data.turnId ?? ""), word: "", stopReason: String(data.stopReason ?? "") });
    }
  } catch {
    // the picker log must never break a run
  }
}

export type TurnHostDeps = {
  shared: Shared;
  agent: Agent;
  asks: Asks;
  delivery: Delivery;
  rec: () => SessionRec;
  about: About;
  grant: () => TurnGrant;
  log: () => FleetEvent[];
  outside: () => Outside | null;
  emit: (type: string, data: Record<string, unknown>) => void;
  phase: TurnHost["phase"];
  cancel: () => Promise<void>;
};

/** Pre-isolate a concurrent run in its own git worktree before engine boot when the base repo is busy. */
export function prepareWorktreeIfBlocked(
  shared: Shared,
  sessionId: string,
  emit: (type: string, data: Record<string, unknown>) => void,
): void {
  const rec = shared.store.getSession(sessionId);
  if (!rec || rec.practice || (rec.worktree?.path && fs.existsSync(rec.worktree.path))) return;
  const base = shared.store.getProject(rec.projectId)?.path;
  if (!base || !shared.folders.blocker(base) || !canIsolateWorktree(base).ok) return;
  try {
    const wt = createWorktree(base, rec.id);
    const updated = shared.store.updateSession(rec.id, { worktree: wt });
    emit("worktree.ready", { ...wt, dirty: false });
    if (updated) emit("session.updated", { session: updated });
  } catch {
    // Fall back to takeOrWorktree / folder lock if pre-isolation fails.
  }
}

/** Combine prior session check/change events with current-turn evidence so Turn-2+ wrap-up sees only final-tree proof. */
export function sessionWrapUpHistory(
  log: FleetEvent[],
  turnFiles: FileChange[],
  turnChecks: CheckFact[],
): { files: FileChange[]; checks: WrapUpCheck[] } {
  const byCmd = new Map<string, WrapUpCheck>();
  if (turnFiles.length === 0) {
    let finalTree = "";
    let finalTurnId = "";
    let finalChangeIdx = -1;
    for (let i = 0; i < log.length; i++) {
      const ev = log[i]!;
      if (ev.type !== "changes") continue;
      const list = Array.isArray(ev.data?.files) ? (ev.data.files as FileChange[]) : [];
      if (!list.length) continue;
      finalChangeIdx = i;
      finalTree = typeof ev.data?.to === "string" ? ev.data.to : "";
      finalTurnId = typeof ev.data?.turnId === "string" ? ev.data.turnId : "";
    }
    for (let i = 0; i < log.length; i++) {
      const ev = log[i]!;
      if (ev.type !== "check" || ev.data?.when !== "after") continue;
      const cmd = typeof ev.data?.command === "string" ? ev.data.command.trim() : "";
      const state = String(ev.data?.state ?? "");
      if (!cmd || (state !== "passed" && state !== "failed" && state !== "timeout")) continue;
      const to = typeof ev.data?.to === "string" ? ev.data.to : "";
      const tid = typeof ev.data?.turnId === "string" ? ev.data.turnId : "";
      if (finalTree) {
        if (to !== finalTree) continue;
      } else if (finalChangeIdx >= 0) {
        const sameFinalTurn = finalTurnId !== "" && tid === finalTurnId;
        if (i < finalChangeIdx && !sameFinalTurn) continue;
      }
      const exit = state === "passed" ? 0 : (typeof ev.data?.exit === "number" && ev.data.exit !== 0 ? ev.data.exit : 1);
      byCmd.set(cmd, { command: cmd, exit });
    }
  }
  for (const c of turnChecks) byCmd.set(c.command, { command: c.command, exit: c.exit });

  let files = turnFiles;
  if (!files.length) {
    const seen = new Map<string, FileChange>();
    for (const ev of log) {
      if (ev.type !== "changes" || !Array.isArray(ev.data?.files)) continue;
      for (const f of ev.data.files as FileChange[]) if (f?.path) seen.set(f.path, f);
    }
    files = [...seen.values()];
  }
  return { files, checks: [...byCmd.values()] };
}

/** Wire a Turn's callbacks to the Run that owns it. */
export function buildTurnHost(deps: TurnHostDeps): TurnHost {
  const { shared, agent, asks, delivery } = deps;
  let activeProject = agent.project().path;
  const baseFolder = () => shared.store.getProject(deps.rec().projectId)?.path ?? activeProject;
  const projectPath = (): string => {
    const wt = deps.rec().worktree?.path;
    if (wt) {
      try { activeProject = fs.realpathSync(wt); } catch { activeProject = wt; }
    }
    return activeProject;
  };
  return {
    get project() { return projectPath(); },
    folder: async (signal) => {
      const existingWt = deps.rec().worktree;
      const own = existingWt?.path && fs.existsSync(existingWt.path) ? existingWt : undefined;
      const release = own
        ? await shared.folders.take(own.path, deps.about, signal)
        : await shared.folders.takeOrWorktree(baseFolder(), deps.rec().id, deps.about, signal, (wt) => {
            const updated = shared.store.updateSession(deps.rec().id, { worktree: wt });
            deps.emit("worktree.ready", { ...wt, dirty: false });
            if (updated) deps.emit("session.updated", { session: updated });
          });
      if (release && own) release.worktree = own;
      const beside = release && besideLine(release.others);
      if (beside) deps.emit("notice", { text: beside, tone: "info" });
      return release;
    },
    snapshots: shared.snapshots,
    get box() { return boxOf(shared, deps.rec(), projectPath()); },
    get agentTmp() { return agent.boxed ? "/tmp" : agent.tmp; },
    mayRun: async (command) => (modeOf(deps.rec()) === "ask" ? askCheck(command, asks, deps.grant()) : null),
    emit: (type, data) => {
      const no = type === "result" ? delivery.refused : null;
      deps.emit(type, no ? { ...data, line: no.line, reason: no.line, ...(no.limit ? { limit: true } : {}) } : data);
    },
    timeoutMs: shared.checkTimeoutMs,
    nudge: (text) => {
      const engine = agent.engine;
      if (engine?.alive && engine.steering) void engine.steer(text, 0).catch(() => {});
    },
    phase: deps.phase,
    send: (blocks, signal, left) => delivery.send(blocks, signal, left),
    had: () => delivery.had,
    steered: () => delivery.steered(),
    cancel: deps.cancel,
    outsideCount: () => deps.outside()?.count ?? 0,
    review: (files) => {
      const rec = deps.rec();
      if (rec.practice) return null;
      const modelKey = rec.connection && rec.model ? rec.connection + "/" + rec.model : undefined;
      return reviewRequest(files, shared.store.dir, modelKey);
    },
    remember: (run) => {
      const rec = deps.rec();
      if (rec.practice) return;
      const modelKey = rec.connection && rec.model ? rec.connection + "/" + rec.model : undefined;
      rememberTurn(shared.store.dir, { ...run, modelKey });
    },
    earlierChecks: () => pastChecks(deps.log()),
    refused: (thisTurn) => {
      const log = deps.log();
      return refusedCommands(thisTurn ? log.slice(log.findLastIndex((e) => e.type === "turn.started") + 1) : log);
    },
    wrappedUp: () => hasWrapUpInLog(deps.log()),
    onWrapUp: (files, checks) => {
      const rec = deps.rec();
      if (rec.practice) return;
      const hist = sessionWrapUpHistory(deps.log(), files, checks);
      const ledger = executeWrapUp({
        project: baseFolder(),
        worktree: rec.worktree,
        files: hist.files,
        checks: hist.checks,
        emit: deps.emit,
      });
      if (ledger.merged && rec.worktree) {
        const updated = shared.store.updateSession(rec.id, { worktree: undefined });
        if (updated) deps.emit("session.updated", { session: updated });
      }
      fireHook(() => shared.hooks.onWrapUp({ sessionId: rec.id, turnId: "", project: baseFolder(), prompt: "wrap up", rec }));
    },
  };
}
