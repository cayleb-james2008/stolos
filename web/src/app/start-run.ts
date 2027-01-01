// Where the start screen sends his first words: the folder his words name, added to the list when only in his notes.
import { api, errText } from "@/lib/api";
import type { AppState, ProjectRec, PromptImage, SessionRec } from "@/lib/types";
import type { Known } from "./useStartTarget.ts";
import { isBlank, takeLast } from "./blank.ts";

const sameFolder = (a: string, b: string) => a.replace(/\/+$/, "") === b.replace(/\/+$/, "");

type Deps = {
  resolve: (text: string) => Promise<Known | null>;
  project: ProjectRec | null;
  session: SessionRec | null;
  projects: ProjectRec[];
  sessions: SessionRec[];
  /** His words go to another run than the one on the screen: what he chose there goes with them. */
  moved?: (from: string, to: string) => void;
  /** The model he picked last. */
  model: AppState["settings"]["model"];
  /** Takes the state the server sent with a newly added folder. */
  onState: (next: { sessions: SessionRec[] }) => void;
  putSession: (session: SessionRec) => void;
  open: (id: string) => Promise<void>;
  sendHere: (text: string, images: PromptImage[]) => Promise<boolean>;
  sendTo: (id: string, text: string, images: PromptImage[]) => Promise<boolean>;
  onError: (text: string) => void;
};

export async function startRun(deps: Deps, text: string, images: PromptImage[]): Promise<boolean> {
  const { project, session, onError } = deps;
  const found = await deps.resolve(text);
  const goal = found ?? (project ? { name: project.name, path: project.path } : null);
  if (!goal) return deps.sendHere(text, images);
  let dest = deps.projects.find((p) => sameFolder(p.path, goal.path)) ?? (project && sameFolder(project.path, goal.path) ? project : null);
  let sessions = deps.sessions;
  if (!dest) {
    try {
      const r = await api<{ project: ProjectRec; state: { sessions: SessionRec[] } }>("/api/projects", { path: goal.path });
      deps.onState(r.state);
      dest = r.project;
      sessions = r.state.sessions;
    } catch (e) {
      onError("Could not add the folder: " + errText(e));
      return false;
    }
  }
  if (session && project && dest.id === project.id) return deps.sendHere(text, images);
  const blank = sessions.find((s) => s.projectId === dest!.id && isBlank(s));
  try {
    let id = blank?.id;
    if (!id) {
      const r = await api<{ session: SessionRec }>("/api/sessions", { projectId: dest.id });
      deps.putSession(r.session);
      id = r.session.id;
    }
    // One that waited unused has the model of the day it was made.
    if (blank) await takeLast(blank, deps.model).catch(() => {});
    if (session && id !== session.id) deps.moved?.(session.id, id);
    await deps.open(id);
    const ok = await deps.sendTo(id, text, images);
    // Back where he was, so his words come back into the box he sees.
    if (!ok && session && id !== session.id) await deps.open(session.id);
    return ok;
  } catch (e) {
    onError("Could not start a run: " + errText(e));
    return false;
  }
}

/** The send the start screen hands the message box. */
export function startSender(given: Omit<Deps, "projects" | "sessions" | "model"> & { state: { projects: ProjectRec[]; sessions: SessionRec[]; settings: AppState["settings"] } | null }) {
  return (text: string, images: PromptImage[]) =>
    given.state
      ? startRun({ ...given, projects: given.state.projects, sessions: given.state.sessions, model: given.state.settings.model }, text, images)
      : Promise.resolve(false);
}
