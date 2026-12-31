// What moves him between runs: a new one, the one above or below, and what the keys do on the screen.
import { neighbour } from "@/lib/run-order";
import { api, sessionUrl } from "@/lib/api";
import { toMessageBox } from "@/lib/hooks";
import type { AppState, SessionRec } from "@/lib/types";
import type { Move } from "./useAppShortcuts.ts";

export function runMoves({ state, session, openId, projectId, empty, running, open, create, stop, refresh, toggleList }: {
  state: AppState;
  session: SessionRec | null;
  openId: string | null;
  projectId: string | null;
  empty: boolean;
  running: boolean;
  open: (id: string) => void;
  create: (projectId: string) => Promise<unknown>;
  stop: () => Promise<void>;
  refresh: () => Promise<void>;
  toggleList: () => void;
}) {
  const newRun = (id: string) => {
    if (session?.projectId === id && empty) return toMessageBox();
    const blank = state.sessions.find((s) => s.projectId === id && !s.turns && s.status === "idle");
    if (!blank) return void create(id);
    open(blank.id);
    // A run waiting unused takes the model he chose last, as a new one would.
    const last = state.settings.model;
    if (last && (last.model !== blank.model || last.connection !== blank.connection || last.effort !== blank.effort)) {
      void api(sessionUrl(blank.id, "model"), last).then(refresh, () => {});
    }
  };
  const move = (step: 1 | -1) => {
    const id = neighbour(state.projects, state.sessions, openId, step);
    if (id && id !== openId) open(id);
  };
  const keys: Record<Move, () => void> = {
    "new-run": () => void (projectId && newRun(projectId)),
    "run-list": toggleList,
    previous: () => move(-1),
    next: () => move(1),
    stop: () => void (running && stop()),
  };
  return { newRun, move, keys };
}
