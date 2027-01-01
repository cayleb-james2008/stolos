// Runs share a folder and none waits for another. Who worked there at the same time is kept, because results, checks
// and undo are all read from its files. Only putting files back needs the folder to itself.
import fs from "node:fs";
import { inside } from "../box-git.ts";

/** The run's name, for the sentence another run is told. */
export type About = () => string;
/** Gives the folder back. `others` are the runs that worked in it at the same time, by title. After `seal` its
 *  files have been read for the last time, so a run that starts now shares nothing with it. */
export type Release = (() => void) & { others: Set<string>; seal: () => void };
type Claim = { folder: string; about: About; only: boolean; others: Set<string>; sealed?: true };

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
  /** Who waits for files that are being put back. */
  private waiting: (() => void)[] = [];

  /** A run that works in this folder, by title. Null when nobody does. */
  blocker(folder: string): string | null {
    const wanted = { folder: real(folder) } as Claim;
    return this.held.find((c) => overlaps(c, wanted))?.about() ?? null;
  }

  /** Resolves with the way to give the folder back, at once unless files are being put back in it; null when `signal`
   *  fired first. With `only` nobody else comes in until it is given back. */
  take(folder: string, about: About, signal?: AbortSignal, only = false): Promise<Release | null> {
    if (signal?.aborted) return Promise.resolve(null);
    const claim: Claim = { folder: real(folder), about, only, others: new Set() };
    return new Promise((done) => {
      const leave = () => {
        this.waiting.splice(this.waiting.indexOf(enter), 1);
        done(null);
      };
      const enter = () => {
        if (this.held.some((c) => c.only && overlaps(c, claim))) return void this.waiting.push(enter);
        signal?.removeEventListener("abort", leave);
        for (const other of this.held.filter((c) => !c.sealed && overlaps(c, claim))) {
          other.others.add(about());
          claim.others.add(other.about());
        }
        this.held.push(claim);
        const release = () => {
          const at = this.held.indexOf(claim);
          if (at >= 0) this.held.splice(at, 1);
          for (const next of this.waiting.splice(0)) next();
        };
        done(Object.assign(release, { others: claim.others, seal: () => void (claim.sealed = true) }));
      };
      signal?.addEventListener("abort", leave, { once: true });
      enter();
    });
  }
}

/** Who this chat was last told works in its folder, by the line or by a result. */
export function toldBeside(log: { type: string; data: Record<string, unknown> }[]): string[] {
  const last = log.findLast((e) => (e.type === "notice" && Array.isArray(e.data.beside)) || (e.type === "result" && Array.isArray(e.data.shared)));
  return last ? ((last.data.beside ?? last.data.shared) as string[]) : [];
}

/** The line the chat gets when a run starts beside others in one folder. Null when it is alone, or has been told. */
export function besideLine(others: Set<string>, told: string[] = []): string | null {
  if ([...others].every((title) => told.includes(title))) return null;
  const names = [...others].map((title) => "\"" + title + "\"");
  const many = names.length > 1;
  return (many ? names.slice(0, -1).join(", ") + " and " + names.at(-1) + " work" : names[0] + " works") + " in this folder too, so this result can include " + (many ? "their" : "its") + " changes.";
}
