// A turn killed with the app goes on by itself: same turn, same start snapshot, all words the engine never had.
import { reopenHold } from "../attic.ts";
import { preloadPromptFiles } from "../preload.ts";
import type { Agent } from "./agent.ts";
import { canUndo, keptLater } from "./changes.ts";
import type { Delivery } from "./delivery.ts";
import { notesSaid } from "./fleet-note.ts";
import { alongWith } from "./heard.ts";
import { beside } from "./message.ts";
import type { ResumeTurn } from "./recover.ts";
import type { Shared } from "./shared.ts";
import { Turn, type Block, type Phase, type TurnHost } from "./turn.ts";
import { STANDS } from "../../../opencode/gui/words.ts";

type ResumeRun = {
  closed: boolean;
  agent: Agent;
  delivery: Delivery;
  shared: Shared;
  turn: Turn | null;
  grant: { all: boolean };
  starting: Promise<unknown> | null;
  done: Promise<void>;
  clearIdle(): void;
  scheduleIdle(): void;
  move(to: "idle" | Phase): void;
  syncStatus(patch?: Record<string, unknown>): void;
  emit(type: string, data: Record<string, unknown>): void;
  host(): TurnHost;
  finish(turn: Turn, first: () => Promise<Block[]>): Promise<void>;
};

const RESUME_NOTE =
  "[Stolos, not the user] Stolos restarted in the middle of this turn. Look at what is already done in the project, and do not repeat work that is already done. Go on where you stopped, and finish the request.";

export async function resumeRun(run: ResumeRun, info: ResumeTurn): Promise<void> {
  if (run.closed) return;
  run.clearIdle();
  let turn: Turn;
  try {
    run.agent.project();
    turn = new Turn(run.host(), info.message, info.unheard, { id: info.turnId, startedAt: info.startedAt, start: info.start, later: info.later });
  } catch (err) {
    await endResume(run, info, String((err as Error).message || err));
    return;
  }
  run.turn = turn;
  run.grant = { all: false };
  run.delivery.newTurn();
  run.move("working");
  try {
    await (run.starting = run.agent.ensure().finally(() => (run.starting = null)));
  } catch (err) {
    run.turn = null;
    run.move("idle");
    run.scheduleIdle();
    await endResume(run, info, String((err as Error).message || err));
    return;
  }
  if (run.closed) {
    run.turn = null;
    run.move("idle");
    await endResume(run, info, "The run was closed.");
    return;
  }
  run.syncStatus();
  run.done = run.finish(turn, () => resumeBlocks(run, info));
}

async function endResume(run: ResumeRun, info: ResumeTurn, why: string): Promise<void> {
  let files = info.found.files;
  try {
    const hold = reopenHold(run.shared.snapshots.dataDir, run.agent.project().path, info.turnId);
    if (hold) files = await hold.settle(files, info.found.from);
    files = keptLater(files, info.later);
  } catch {
    // the changes already found are still true
  }
  const line = "Stolos restarted, but could not go on: " + why;
  const { from, to } = info.found;
  if (from !== to || files.length) run.emit("changes", { turnId: info.turnId, from, to, files });
  run.emit("result", { turnId: info.turnId, word: "STOPPED", line, reason: line + " Your next message carries on from there.", source: "ts", seconds: 0, undo: { ready: canUndo(files, false) } });
  run.emit("turn.ended", { turnId: info.turnId, stopReason: "connection_lost", usage: null, recovered: true, unheard: info.unheard });
  run.syncStatus({ status: "error", lastStopReason: "connection_lost", unseen: true, left: STANDS.failed });
}

async function resumeBlocks(run: ResumeRun, info: ResumeTurn): Promise<Block[]> {
  const agent = run.agent;
  await agent.ensure();
  const rec = run.shared.store.getSession(info.sessionId);
  const project = agent.project();
  const texts = [
    await agent.story(false, info.turnId),
    RESUME_NOTE,
    alongWith(info.unheard),
    info.message ? preloadPromptFiles(project.path, info.message) : null,
    ...(rec ? await beside(run.shared, agent, rec, info.message) : []),
    // The kill may have taken them before the engine saved them.
    info.unheard.length ? notesSaid(run.shared.events.eventsFor(info.sessionId)) : null,
  ];
  return texts.filter((text): text is string => Boolean(text)).map((text) => ({ type: "text", text }));
}
