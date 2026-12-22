// Snapshots of a project's files in a private shadow repository: what changed, show it, put it back.
import fs from "node:fs";
import path from "node:path";
import type { DiffLine, DiffPreview } from "./types.ts";
import { checkTree, entries, git, nulList, openRepo, TooMany } from "./snapshots-git.ts";
import type { Repo } from "./snapshots-git.ts";
import { applyTo, plan, restore } from "./snapshots-restore.ts";
import type { PatchPlan, Restored } from "./snapshots-restore.ts";
import { takeTree, readUnstored, isUnder, shadowOf, unlike } from "./snapshots-take.ts";
import { kindOf, LIMITS, NOT_SHOWN, NOTES, readStandIn, storedIn } from "./snapshots-standins.ts";
import { atticOf } from "./attic.ts";

export type { DiffPreview, PatchPlan, Restored };
export type FileChange = { path: string; status: "added" | "changed" | "deleted"; added: number; removed: number; binary: boolean; size: number; hidden?: boolean;
  /** A file no snapshot holds: whether there is a copy (see attic.ts), and what to say about it. */
  kept?: boolean; note?: string;
  /** Changed after Stolos had stopped: his own edit, which Undo must leave. */
  later?: true };

export class Snapshots {
  private static queues = new Map<string, Promise<unknown>>();
  readonly dataDir: string;
  /** What is too big to store, see snapshots-standins.ts. */
  readonly limits = { ...LIMITS };

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
  }

  /** One operation at a time per project: they share the shadow index. */
  private async run<T>(project: string, work: (repo: Repo) => Promise<T>): Promise<T> {
    const root = fs.realpathSync(project);
    const shadow = shadowOf(this.dataDir, root);
    return this.next(shadow, async () => work(await openRepo(shadow, root, this.dataDir)));
  }

  private next<T>(shadow: string, work: () => T | Promise<T>): Promise<T> {
    const next = (Snapshots.queues.get(shadow) ?? Promise.resolve()).catch(() => {}).then(work);
    Snapshots.queues.set(shadow, next);
    const done = () => void (Snapshots.queues.get(shadow) === next && Snapshots.queues.delete(shadow));
    next.then(done, done);
    return next;
  }

  /** Drop all that was kept for a folder: now, or once a snapshot that is being taken is done. `root` is its real path; it may be gone. */
  forget(root: string): Promise<void> | void {
    const shadow = shadowOf(this.dataDir, root);
    const clear = () => {
      for (const dir of [shadow, atticOf(this.dataDir, root)]) fs.rmSync(dir, { recursive: true, force: true });
    };
    return Snapshots.queues.has(shadow) ? this.next(shadow, clear) : clear();
  }

  /** Throws, in words for him, when a folder that is to be a project holds more files than a snapshot can follow. */
  async fits(folder: string): Promise<void> {
    const root = fs.realpathSync(folder);
    const known = fs.existsSync(shadowOf(this.dataDir, root));
    try {
      await this.run(root, (repo) => unlike(repo, this.limits));
    } catch (error) {
      if (!known) await this.forget(root);
      if (error instanceof TooMany) throw Object.assign(new Error("Stolos cannot keep a way back for the files in this folder: " + error.message + "."), { status: 400 });
    }
  }

  /** skipped: files left out because they are unreadable or still being written, and nested repos that could not be listed. */
  take(project: string): Promise<{ tree: string; ms: number; skipped: string[] }> {
    const started = performance.now();
    return this.run(project, async (repo) => {
      const taken = await takeTree(repo, this.limits);
      return { ...taken, ms: Math.round(performance.now() - started) };
    });
  }

  changes(project: string, from: string, to: string): Promise<FileChange[]> {
    return this.run(project, async (repo) => {
      const list = await entries(repo, from, to);
      if (!list.length) return [];
      const [stats, stored] = await Promise.all([
        git(repo, ["diff-tree", "-r", "-z", "--no-renames", "--numstat", "--no-ext-diff", "--no-textconv", from, to]),
        storedIn(repo, list),
      ]);
      const counts = new Map(nulList(stats.out).map((line) => {
        const [added, removed, ...name] = line.split("\t");
        return [name.join("\t"), [added!, removed!] as const];
      }));
      const missing = { from: readUnstored(repo, from).skipped, to: readUnstored(repo, to).skipped };
      return list.flatMap((entry): FileChange[] => {
        const status = entry.status === "A" ? "added" : entry.status === "D" ? "deleted" : "changed";
        const file = { path: entry.path, status, added: 0, removed: 0, binary: true, size: stored.get(entry.status === "D" ? entry.oldOid : entry.newOid)?.size ?? 0 } as const;
        const kind = kindOf(stored, entry);
        if (kind === "secret") return [{ ...file, binary: false, size: 0, hidden: true }];
        // Before 0.11.2 a big file was only noted as left out, so whether it changed since cannot be told.
        if (kind === "big") return status === "added" && isUnder(missing.from, entry.path) ? [] : [{ ...file, kept: false, note: NOTES[status] }];
        // Unreadable at one of the two times: that is a change, not a delete or an add.
        if ((status === "deleted" && isUnder(missing.to, entry.path)) || (status === "added" && isUnder(missing.from, entry.path))) return [{ ...file, status: "changed", size: 0 }];
        const [added, removed] = counts.get(entry.path) ?? ["0", "0"];
        return [added === "-" ? file : { ...file, binary: false, added: Number(added), removed: Number(removed) }];
      });
    });
  }

  diff(project: string, from: string, to: string, file: string, maxLines = 600): Promise<DiffPreview> {
    return this.run(project, async (repo) => {
      const entry = (await entries(repo, from, to)).find((e) => e.path === file);
      const preview: DiffPreview = { path: file, additions: 0, deletions: 0, lines: [], truncated: false, created: entry?.status === "A", changed: !!entry };
      if (!entry) return preview;
      const kind = kindOf(await storedIn(repo, [entry]), entry);
      if (kind) return { ...preview, lines: [{ t: "hunk", text: kind === "secret" ? NOT_SHOWN : "too big to show" }] };
      const { out } = await git(repo, ["diff-tree", "-r", "-p", "-U3", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", from, to, "--", file]);
      // The exact path sorts first; a file that turned into a link (or back) has two sections.
      const sections = out.toString("utf8").split(/^diff --git .*$/m).slice(1, entry.status === "T" ? 3 : 2);
      const add = (t: DiffLine["t"], text: string) => {
        if (preview.lines.length < maxLines) preview.lines.push({ t, text: text.replace(/\r$/, "") });
        else preview.truncated = true;
      };
      for (const section of sections) {
        let inHunk = false;
        const lines = section.split("\n");
        lines.pop();
        for (const line of lines) {
          if (line.startsWith("@@")) {
            inHunk = true;
            add("hunk", line);
          } else if (!inHunk) continue;
          else if (line.startsWith("+")) {
            preview.additions++;
            add("add", line.slice(1));
          } else if (line.startsWith("-")) {
            preview.deletions++;
            add("del", line.slice(1));
          } else if (line.startsWith(" ")) add("ctx", line.slice(1));
        }
      }
      return preview;
    });
  }

  file(project: string, tree: string, file: string): Promise<Buffer | null> {
    return this.run(project, async (repo) => {
      checkTree(tree);
      return git(repo, ["cat-file", "blob", tree + ":" + file]).then((r) => (readStandIn(r.out) ? null : r.out), () => null);
    });
  }

  /** Put the to version back for every file that is still exactly as in from. Anything changed since is left alone and named. */
  restore(project: string, from: string, to: string, files?: string[], skip?: string[]): Promise<Restored> {
    return this.run(project, (repo) => restore(repo, from, to, files, skip));
  }

  /** Forget every snapshot not in the list. Slow, so run it rarely. */
  keep(project: string, trees: string[]): Promise<void> {
    return this.run(project, async (repo) => {
      for (const tree of trees) checkTree(tree);
      const wanted = new Set(trees);
      const refs = (await git(repo, ["for-each-ref", "--format=%(refname)", "refs/keep/"])).out.toString().split("\n").filter(Boolean);
      const known = (await git(repo, ["cat-file", "--batch-check=%(objecttype)"], { input: [...wanted].map((t) => t + "\n").join("") })).out.toString().split("\n");
      const commands = [...wanted].flatMap((tree, i) => (known[i] === "tree" ? ["update refs/keep/" + tree + " " + tree] : []));
      for (const ref of refs) if (!wanted.has(ref.slice("refs/keep/".length))) commands.push("delete " + ref);
      await git(repo, ["update-ref", "--stdin"], { input: commands.map((c) => c + "\n").join("") });
      await git(repo, ["repack", "-a", "-d", "-q"]);
      await git(repo, ["prune", "--expire=now"]);
      const notes = path.join(repo.shadow, "unstored");
      for (const name of fs.existsSync(notes) ? fs.readdirSync(notes) : []) if (!wanted.has(name)) fs.rmSync(path.join(notes, name));
    });
  }

  /** What a copy of the project needs written and removed to go from one snapshot to another. Contents come from file(project, to, path). */
  patchPlan(project: string, from: string, to: string): Promise<PatchPlan> {
    return this.run(project, (repo) => plan(repo, from, to));
  }

  /** Write that difference into a copy of the project; `only` picks the files. */
  applyTo(dir: string, project: string, from: string, to: string, only: (file: string) => boolean = () => true): Promise<void> {
    return this.run(project, (repo) => applyTo(repo, dir, from, to, only));
  }
}
