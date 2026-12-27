import type { FleetEvent, SessionRec } from "../types.ts";
import type { Agent } from "./agent.ts";
import type { Asks } from "./asks.ts";
import type { Delivery } from "./delivery.ts";
import type { Outside } from "./outside.ts";
import { askCheck, type TurnGrant } from "./permission.ts";
import { modeOf } from "./mode.ts";
import type { About } from "./folders.ts";
import type { Turn, TurnHost } from "./turn.ts";
import { commandOf, exitOf, isShell, type CardChange } from "./cards.ts";
import { looksLikeCheck } from "../checks.ts";
import { pastChecks, refusedCommands } from "./history.ts";
import type { Shared } from "./shared.ts";
import { logEnded, logOpened } from "../picker-log.ts";
import { rememberTurn, reviewRequest } from "./crew.ts";
import { fireHook } from "./hooks.ts";
import { SwarmBoard } from "./swarm-board.ts";
import { executeWrapUp, hasWrapUpInLog } from "./wrap-up.ts";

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
): void {
  const engine = agent.engine;
  if (!turn.begun || phase !== "working" || !engine?.alive || !engine.steering) {
    turn.queue(sent);
    return;
  }
  delivery.steers.push(
    engine.steer(sent, 0).then(
      (how) => (how === "dropped" ? turn.queue(sent) : turn.taken(sent)),
      // The engine's turn ended before it took the message: it goes out as the next prompt.
      () => turn.queue(sent),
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

/** Wire a Turn's callbacks to the Run that owns it. */
export function buildTurnHost(deps: TurnHostDeps): TurnHost {
  const { shared, agent, asks, delivery } = deps;
  return {
    project: agent.project().path,
    folder: (signal) =>
      shared.folders.takeOrWorktree(agent.project().path, deps.rec().id, deps.about, signal, asks, (wt) => {
        const updated = shared.store.updateSession(deps.rec().id, { worktree: wt });
        deps.emit("worktree.ready", { ...wt, dirty: false });
        if (updated) deps.emit("session.updated", { session: updated });
      }),
    snapshots: shared.snapshots,
    box: agent.box(),
    agentTmp: agent.boxed ? "/tmp" : agent.tmp,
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
      const ledger = executeWrapUp({
        project: agent.project().path,
        worktree: rec.worktree,
        files,
        checks,
        emit: deps.emit,
      });
      if (ledger.merged && rec.worktree) {
        const updated = shared.store.updateSession(rec.id, { worktree: undefined });
        if (updated) deps.emit("session.updated", { session: updated });
      }
      fireHook(() => shared.hooks.onWrapUp({ sessionId: rec.id, turnId: "", project: agent.project().path, prompt: "wrap up", rec }));
    },
  };
}
