// What moves him between runs: a new one, the one above or below, and what the keys do on the screen.
import { api, sessionUrl } from "@/lib/api";
import { neighbour } from "@/lib/run-order";
import { toMessageBox } from "@/lib/hooks";
import type { AppState, SessionRec } from "@/lib/types";
import { isBlank, takeLast } from "./blank.ts";
import type { Move } from "./useAppShortcuts.ts";

export function runMoves({ state, listed, session, openId, projectId, running, open, create, stop, refresh, toggleList, put, forget }: {
  state: AppState;
  /** The runs the list shows. */
  listed: SessionRec[];
  session: SessionRec | null;
  openId: string | null;
  projectId: string | null;
  running: boolean;
  open: (id: string) => void;
  create: (projectId: string) => Promise<unknown>;
  stop: () => Promise<void>;
  refresh: () => Promise<void>;
  toggleList: () => void;
  put: (session: SessionRec) => void;
  /** An empty run taken again is new to him: nothing he chose in it stays. */
  forget: (id: string) => void;
}) {
  /** An empty run he asks for is the newest there is: at the top, marked "now". */
  const again = (run: SessionRec) => {
    put({ ...run, updatedAt: Date.now() });
    void api(sessionUrl(run.id, "again"), {}).catch(() => {});
  };
  const newRun = (id: string) => {
    // Words waiting in the open one stay with it: he asked for another.
    if (session?.projectId === id && isBlank(session)) {
      again(session);
      return toMessageBox();
    }
    const blank = state.sessions.find((s) => s.projectId === id && isBlank(s));
    if (!blank) return void create(id);
    forget(blank.id);
    again(blank);
    open(blank.id);
    void takeLast(blank, state.settings.model).then(refresh, () => {});
  };
  const move = (step: 1 | -1) => {
    const id = neighbour(state.projects, listed, openId, step);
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
