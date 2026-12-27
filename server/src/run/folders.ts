// One run at a time works in a folder, unless he says otherwise: results, checks and undo are all read from its files.
import fs from "node:fs";
import type { WorktreeRec } from "../types.ts";
import { inside } from "../box-git.ts";
import type { AskCard, Asks } from "./asks.ts";
import { canIsolateWorktree, createWorktree } from "./worktrees.ts";

/** Who has a folder, for the sentence another run is told. */
export type About = () => { title: string; asking: boolean };
/** Gives the folder back. `others` are the runs that worked in it at the same time, by title. After `seal` its
 *  files have been read for the last time, so a run that starts now shares nothing with it. */
export type Release = (() => void) & { others: Set<string>; seal: () => void; worktree?: WorktreeRec };
type Claim = { folder: string; about: About; grant: () => void; others: Set<string>; sealed?: true };

/** What he is asked while a run waits. */
const waitCard = (other: ReturnType<About>): AskCard => ({
  kind: "question",
  from: "main",
  title: "\"" + other.title + "\" " + (other.asking ? "has this folder and needs your answer" : "is working in this folder"),
  detail: "This starts when that is done. Started now, both change the same files: each result then also covers what the other did, and neither can be undone.",
  options: [{ id: "now", label: "Start now", tone: "primary" }, { id: "wait", label: "Wait", tone: "plain" }],
});

const real = (folder: string): string => {
  try {
    return fs.realpathSync(folder);
  } catch {
    return folder;
  }
};
// A folder inside another is the same folder.
const overlaps = (a: Claim, b: Claim): boolean => inside(a.folder, b.folder) || inside(b.folder, a.folder);

export class Folders {
  private held: Claim[] = [];
  private line: Claim[] = [];

  /** The run in the way of this folder, holding it or ahead in line. Null when it is free. */
  blocker(folder: string): ReturnType<About> | null {
    const wanted = { folder: real(folder) } as Claim;
    return [...this.held, ...this.line].find((c) => overlaps(c, wanted))?.about() ?? null;
  }

  /** Resolves with the way to give the folder back, or null when `signal` fired first. First come, first served;
   *  once `now` fires the folder is shared with whoever has it. */
  take(folder: string, about: About, signal?: AbortSignal, now?: AbortSignal): Promise<Release | null> {
    if (signal?.aborted) return Promise.resolve(null);
    return new Promise((done) => {
      const leave = () => {
        this.line.splice(this.line.indexOf(claim), 1);
        done(null);
        this.next();
      };
      const share = () => {
        for (const other of this.held.filter((c) => !c.sealed && overlaps(c, claim))) {
          other.others.add(about().title);
          claim.others.add(other.about().title);
        }
        this.give(claim);
      };
      const claim: Claim = {
        folder: real(folder),
        about,
        others: new Set(),
        grant: () => {
          signal?.removeEventListener("abort", leave);
          now?.removeEventListener("abort", share);
          const release = () => {
            const at = this.held.indexOf(claim);
            if (at >= 0) this.held.splice(at, 1);
            this.next();
          };
          done(Object.assign(release, { others: claim.others, seal: () => void (claim.sealed = true) }));
        },
      };
      signal?.addEventListener("abort", leave, { once: true });
      now?.addEventListener("abort", share, { once: true });
      this.line.push(claim);
      this.next();
    });
  }

  /** He often has several runs in one project, so one that would have to wait offers not to. */
  async takeOrAsk(folder: string, about: About, signal: AbortSignal, asks: Asks): Promise<Release | null> {
    const other = this.blocker(folder);
    if (!other) return this.take(folder, about, signal);
    const [now, over] = [new AbortController(), new AbortController()];
    void asks.ask(waitCard(other), over.signal).then((a) => a.choice === "now" && now.abort());
    const release = await this.take(folder, about, signal, now.signal);
    over.abort();
    return release;
  }

  /** For git repos with commits, isolate a second concurrent run in its own worktree instead of blocking on a modal. */
  async takeOrWorktree(
    folder: string,
    sessionId: string,
    about: About,
    signal: AbortSignal,
    asks: Asks,
    onWorktree?: (wt: WorktreeRec) => void,
  ): Promise<Release | null> {
    if (!this.blocker(folder)) return this.take(folder, about, signal);
    if (canIsolateWorktree(folder).ok) {
      try {
        const wt = createWorktree(folder, sessionId);
        onWorktree?.(wt);
        const release = await this.take(wt.path, about, signal);
        if (release) release.worktree = wt;
        return release;
      } catch {
        // Fall through to folder lock if worktree creation fails for any host reason.
      }
    }
    return this.takeOrAsk(folder, about, signal, asks);
  }

  private next(): void {
    for (const claim of [...this.line]) {
      const ahead = this.line.slice(0, this.line.indexOf(claim));
      if (![...this.held, ...ahead].some((other) => overlaps(other, claim))) this.give(claim);
    }
  }

  private give(claim: Claim): void {
    this.line.splice(this.line.indexOf(claim), 1);
    this.held.push(claim);
    claim.grant();
  }
}
