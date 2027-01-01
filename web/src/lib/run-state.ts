// The one reducer from a run's events to what the screen shows. Pure: the input state is never changed,
// and items that did not change keep their identity so the chat only redraws what moved.
import type {
  Ask, AskDone, Changes, Check, ConfigOption, FleetEvent, Helper, IntakeSpec, LastCheck, Memory, Noted, PlanStep, PromptImage, Result, SwarmPost, ToolState,
} from "./types.ts";
import type { End } from "../../../opencode/gui/asked.ts";
import type { Ran } from "../../../opencode/gui/checks.ts";
import { applyEvent } from "./run-events.ts";

export type Item =
  /** `sent`: on the screen already, and still on its way to the server. `add` names what he added to running work,
   *  which `waits` until the engine has taken it; `held` while it has not even left for the engine and he can take it back.
   *  `message` is what OpenCode calls it. */
  | { kind: "you"; id: string; text: string; at?: number; message?: string; images?: PromptImage[]; files?: string[]; steer?: boolean; sent?: boolean; add?: string; waits?: boolean; held?: boolean; takenAt?: number }
  /** `end` stands on the last words of an answer that is complete: which model gave it, and in how long. */
  | { kind: "agent"; id: string; text: string; end?: { ms: number; model?: string; connection?: string } }
  | { kind: "work"; id: string; steps: ToolState[]; startedAt: number; endedAt: number; turnId: string; pictures?: string[] }
  /** The helpers of one turn, as they were then: a later turn may give the same name new work. */
  | { kind: "fleet"; id: string; turnId: string; helpers: Helper[] }
  | { kind: "answered"; id: string; askId: string }
  | { kind: "result"; id: string; turnId: string }
  /** `about`: a newer line about the same thing takes its place. */
  | { kind: "notice"; id: string; text: string; tone: "info" | "warn" | "error"; about?: string };

export type AskState = Ask & { done?: AskDone };

export type RunState = {
  items: Item[];
  /** tool call id to the index of the work item holding it */
  toolAt: Record<string, number>;
  asks: Record<string, AskState>;
  helpers: Record<string, Helper>;
  checks: Check[];
  changes: Record<string, Changes>;
  results: Record<string, Result>;
  plan: PlanStep[];
  /** The plan is what he asked for, from the run page that names this chat. */
  asked: boolean;
  lastCheck: LastCheck | null;
  skills: string[];
  memory: Memory | null;
  /** How much of its memory the engine says is used, once it has said numbers. */
  usage: { used: number; size: number } | null;
  /** Who the chat was last told works in its folder. */
  beside: string[];
  noted: Noted[];
  running: boolean;
  turnId: string;
  turnStartedAt: number;
  /** When he asked for what it works on. A helper that comes back begins a turn of its own, he need not. */
  askedAt: number;
  /** When work ended and how, the newest first, and when he said no to a step. */
  ends: End[];
  noes: number[];
  /** The checks that ran in a chat of OpenCode and said how it went. */
  tested: Ran[];
  /** When the work stood still because it needed his answer. The last one has no end yet while it does. */
  waits: { from: number; to?: number }[];
  /** The last thing the main agent did was write words. */
  writing: boolean;
  /** His words for the running turn have arrived, so more words steer it. */
  heard: boolean;
  turns: number;
  stopped: boolean;
  /** What his message put aside when he sent it: it is back should the message not get there. */
  aside: Pick<RunState, "plan" | "heard" | "stopped" | "running" | "turnStartedAt"> | null;
  /** He pressed Stop, and the work has not ended yet. */
  stopping: boolean;
  configOptions: ConfigOption[];
  swarmPosts: SwarmPost[];
  intakeSpec: IntakeSpec | null;
  wrappedUp: boolean;
  seq: number;
};

export function emptyRun(): RunState {
  return {
    items: [], toolAt: {}, asks: {}, helpers: {}, checks: [], changes: {},
    results: {}, plan: [], asked: false, lastCheck: null, skills: [], memory: null, usage: null, beside: [], noted: [], running: false, turnId: "", turnStartedAt: 0, askedAt: 0, ends: [], noes: [], tested: [], waits: [], writing: false, heard: false, turns: 0,
    stopped: false, aside: null, stopping: false, configOptions: [], swarmPosts: [], intakeSpec: null, wrappedUp: false, seq: 0,
  };
}

/** Apply a batch of events. Events at or below the last seen seq are skipped. */
export function applyEvents(state: RunState, events: FleetEvent[]): RunState {
  if (!events.length) return state;
  const draft: RunState = {
    ...state,
    items: state.items.slice(),
    toolAt: { ...state.toolAt },
    asks: { ...state.asks },
    helpers: { ...state.helpers },
    checks: state.checks.slice(),
    changes: { ...state.changes },
    results: { ...state.results },
    swarmPosts: state.swarmPosts.slice(),
  };
  for (const ev of events) {
    if (ev.seq > 0) {
      if (ev.seq <= draft.seq) continue;
      draft.seq = ev.seq;
    }
    applyEvent(draft, ev);
  }
  return draft;
}

export const reduceEvents = (events: FleetEvent[]): RunState => applyEvents(emptyRun(), events);
