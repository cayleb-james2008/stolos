// Tells him a run finished or asks while no Stolos window is in front, through the desktop's own notify-send; where
// that is missing nothing happens. Of the run only its title goes out, nothing that was said.
import { spawn } from "node:child_process";
import type { Store } from "./store.ts";
import type { FleetEvent } from "./types.ts";

/** A shorter request he is still waiting at. */
const LONG_MS = 10_000;
const FAILED = ["error", "refusal", "connection_lost"];

const notifySend = (title: string, line: string): void => {
  spawn("notify-send", ["--app-name=Stolos", "--", title, line], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
};

export class Notifier {
  /** The windows that are open, and whether each is in front. */
  private windows = new Map<string, boolean>();
  private began = new Map<string, number>();
  private store: Store;
  private show: (title: string, line: string) => void;

  constructor(store: Store, show = notifySend) {
    this.store = store;
    this.show = show;
  }

  see(event: FleetEvent): void {
    const { sessionId: id, type, at, data } = event;
    if (!id) return;
    if (type === "turn.started") return void (this.began.has(id) || this.began.set(id, at));
    if (type === "ask") return this.tell(id, "Asks you something");
    if (type !== "turn.ended" && type !== "session.error") return;
    const from = this.began.get(id);
    // Its helpers work on, and it comes back to them: this was not the end.
    if (data.going) return;
    this.began.delete(id);
    // His own Stop needs no telling.
    if (from === undefined || at - from <= LONG_MS || data.stopReason === "cancelled") return;
    const failed = type === "session.error" || Boolean(data.error) || FAILED.includes(String(data.stopReason));
    this.tell(id, failed ? "Stopped with an error" : "Finished");
  }

  private tell(id: string, line: string): void {
    const run = this.store.getSession(id);
    // OpenCode tells him about the chats he began there.
    if (!run || run.practice || (run.inOpenCode && !run.mine) || !this.store.notifyOn() || [...this.windows.values()].includes(true)) return;
    this.show(run.title || "A run", line);
  }

  front(window: string, on: boolean): void {
    if (this.windows.has(window) || this.windows.size < 50) this.windows.set(window, on);
  }

  gone(window: string): void {
    this.windows.delete(window);
  }
}
