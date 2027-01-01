// A run he asked for and never used holds nothing. The screen does not list it; the old ones go when Stolos starts.
// A younger one may hold words typed on a screen that stayed open while Stolos restarted, so it waits a day.
import type { Store } from "../store.ts";
import { forgetFolder } from "../claude/folder.ts";
import { forgetPictures } from "./pictures.ts";

const DAY = 86_400_000;

export function dropEmpty(store: Store): void {
  for (const s of store.listSessions()) {
    if (s.turns || s.status !== "idle" || s.title !== "Untitled run" || s.titleLocked || s.practice) continue;
    if (Date.now() - s.updatedAt < DAY || store.readEvents(s.id).some((e) => e.type === "user.message")) continue;
    forgetFolder(store.dir, s.id);
    forgetPictures(store.dir, s.id);
    store.removeSession(s.id);
  }
}
