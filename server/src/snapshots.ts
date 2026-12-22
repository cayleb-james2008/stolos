// Snapshots of a project's files in a private shadow repository: what changed, show it, put it back.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DiffLine, DiffPreview } from "./types.ts";
import { checkTree, entries, git, nulList, openRepo } from "./snapshots-git.ts";
import type { Entry, Repo } from "./snapshots-git.ts";
import { takeTree, readUnstored, isUnder, shadowOf } from "./snapshots-take.ts";
import { isStandIn, NOT_SHOWN } from "./snapshots-hidden.ts";
import { atticOf } from "./attic.ts";

export type { DiffPreview };
export type FileChange = { path: string; status: "added" | "changed" | "deleted"; added: number; removed: number; binary: boolean; size: number; hidden?: boolean;
  /** A file no snapshot holds (see attic.ts): whether a copy exists, and what to say about it. */
  kept?: boolean; note?: string };
export type PatchPlan = { write: { path: string; mode: number; blob: string }[]; remove: string[] };
export type Restored = { restored: string[]; kept: { path: string; why: string }[] };

export class Snapshots {
  private static queues = new Map<string, Promise<unknown>>();
  readonly dataDir: string;

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
  }

  /** One operation at a time per project: they share the shadow index. */
  private async run<T>(project: string, work: (repo: Repo) => Promise<T>): Promise<T> {
    const root = fs.realpathSync(project);
    const shadow = shadowOf(this.dataDir, root);
    const next = (Snapshots.queues.get(shadow) ?? Promise.resolve())
      .catch(() => {})
      .then(async () => work(await openRepo(shadow, root, this.dataDir)));
    Snapshots.queues.set(shadow, next);
    return next;
  }

  /** Drop all that was kept for a folder that is gone for good. `project` is its real path. */
  forget(project: string): void {
    fs.rmSync(shadowOf(this.dataDir, project), { recursive: true, force: true });
    fs.rmSync(atticOf(this.dataDir, project), { recursive: true, force: true });
  }

  /** skipped: files left out because they are over 20 MB, unreadable or still being written, and nested repos that could not be listed. */
  take(project: string): Promise<{ tree: string; ms: number; skipped: string[] }> {
    const started = performance.now();
    return this.run(project, async (repo) => {
      const taken = await takeTree(repo);
      return { ...taken, ms: Math.round(performance.now() - started) };
    });
  }

  changes(project: string, from: string, to: string): Promise<FileChange[]> {
    return this.run(project, async (repo) => {
      const list = await entries(repo, from, to);
      if (!list.length) return [];
      const [stats, sizes] = await Promise.all([
        git(repo, ["diff-tree", "-r", "-z", "--no-renames", "--numstat", "--no-ext-diff", "--no-textconv", from, to]),
        git(repo, ["cat-file", "--batch-check=%(objectsize)"], { input: list.map((e) => (e.status === "D" ? e.oldOid : e.newOid) + "\n").join("") }),
      ]);
      const counts = new Map(nulList(stats.out).map((line) => {
        const [added, removed, ...name] = line.split("\t");
        return [name.join("\t"), [added!, removed!] as const];
      }));
      const size = sizes.out.toString().split("\n");
      const missing = { from: readUnstored(repo, from).skipped, to: readUnstored(repo, to).skipped };
      const hidden = hiddenIn(repo, from, to);
      return list.map((entry, i) => {
        const status = entry.status === "A" ? "added" : entry.status === "D" ? "deleted" : "changed";
        if (hidden(entry)) return { path: entry.path, status, added: 0, removed: 0, binary: false, size: 0, hidden: true };
        // A file too big to keep is absent from the tree although it is on disk: that is a change, not a delete or an add.
        if ((entry.status === "D" && isUnder(missing.to, entry.path)) || (entry.status === "A" && isUnder(missing.from, entry.path))) {
          return { path: entry.path, status: "changed", added: 0, removed: 0, binary: true, size: 0 };
        }
        const [added, removed] = counts.get(entry.path) ?? ["0", "0"];
        const binary = added === "-";
        return {
          path: entry.path,
          status,
          added: binary ? 0 : Number(added),
          removed: binary ? 0 : Number(removed),
          binary,
          size: Number(size[i]) || 0,
        };
      });
    });
  }

  diff(project: string, from: string, to: string, file: string, maxLines = 600): Promise<DiffPreview> {
    return this.run(project, async (repo) => {
      const entry = (await entries(repo, from, to)).find((e) => e.path === file);
      const preview: DiffPreview = { path: file, additions: 0, deletions: 0, lines: [], truncated: false, created: entry?.status === "A", changed: !!entry };
      if (!entry) return preview;
      if (hiddenIn(repo, from, to)(entry)) return { ...preview, lines: [{ t: "hunk", text: NOT_SHOWN }] };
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
      if (readUnstored(repo, tree).hidden.includes(file)) return null;
      return git(repo, ["cat-file", "blob", tree + ":" + file]).then((r) => (isStandIn(r.out) ? null : r.out), () => null);
    });
  }

  /** Put the to version back for every file that is still exactly as in from. Anything changed since is left alone and named. */
  restore(project: string, from: string, to: string, files?: string[]): Promise<Restored> {
    return this.run(project, async (repo) => {
      const wanted = files && new Set(files);
      const list = (await entries(repo, from, to)).filter((e) => !wanted || wanted.has(e.path));
      const unstored = readUnstored(repo, to);
      const notSaved = [...unstored.skipped, ...unstored.ignored];
      const result: Restored = { restored: [], kept: [] };
      const hidden = hiddenIn(repo, from, to);
      // Removals first, so a folder that has to become a file again is already empty.
      list.sort((a, b) => Number(a.status !== "D") - Number(b.status !== "D"));
      for (const entry of list) {
        if (hidden(entry)) {
          result.kept.push({ path: entry.path, why: NOT_SHOWN });
          continue;
        }
        // A path that was a file and is a folder again in the wanted version is already as wanted.
        const folder = entry.status === "D" && list.some((e) => e.status === "A" && e.path.startsWith(entry.path + "/"));
        if (folder && fs.lstatSync(path.join(repo.root, entry.path), { throwIfNoEntry: false })?.isDirectory()) {
          result.restored.push(entry.path);
          continue;
        }
        const why = await putBack(repo, entry, notSaved).catch((error: NodeJS.ErrnoException) => "it could not be written (" + (error.code ?? error.message) + ")");
        if (why) result.kept.push({ path: entry.path, why });
        else result.restored.push(entry.path);
      }
      return result;
    });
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

  /** The files a folder needs written and removed to go from one snapshot to another. Contents come from file(project, to, path). */
  patchPlan(project: string, from: string, to: string): Promise<PatchPlan> {
    return this.run(project, async (repo) => plan(repo, from, to));
  }

  /** Write that difference into a folder; `only` picks the files. */
  applyTo(dir: string, project: string, from: string, to: string, only: (file: string) => boolean = () => true): Promise<void> {
    return this.run(project, async (repo) => {
      const { write, remove } = await plan(repo, from, to);
      const target = path.resolve(dir);
      for (const file of remove.filter(only)) {
        if (linkOnTheWay(target, file)) continue;
        fs.rmSync(path.join(target, file), { force: true });
        removeEmptyParents(target, file);
      }
      for (const item of write.filter((w) => only(w.path))) {
        if (linkOnTheWay(target, item.path)) throw new Error("a link is in the way of " + item.path);
        const content = (await git(repo, ["cat-file", "blob", item.blob])).out;
        writeEntry(path.join(target, item.path), item.mode, content);
      }
    });
  }
}

/** Whether either side of an entry is a stand-in rather than the file. */
function hiddenIn(repo: Repo, from: string, to: string): (entry: Entry) => boolean {
  const before = new Set(readUnstored(repo, from).hidden);
  const after = new Set(readUnstored(repo, to).hidden);
  return (entry) => (entry.status !== "A" && before.has(entry.path)) || (entry.status !== "D" && after.has(entry.path));
}

async function plan(repo: Repo, from: string, to: string): Promise<PatchPlan> {
  const hidden = hiddenIn(repo, from, to);
  const list = (await entries(repo, from, to)).filter((e) => !hidden(e));
  const unstored = readUnstored(repo, to);
  const notSaved = [...unstored.skipped, ...unstored.ignored];
  return {
    write: list.filter((e) => e.status !== "D").map((e) => ({ path: e.path, mode: parseInt(e.newMode, 8), blob: e.newOid })),
    remove: list.filter((e) => e.status === "D" && !isUnder(notSaved, e.path)).map((e) => e.path),
  };
}

type OnDisk = { mode: string; oid: string } | null;

function onDisk(file: string): OnDisk {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
  }
  if (!stat.isFile() && !stat.isSymbolicLink()) return { mode: "other", oid: "" };
  const content = stat.isFile() ? fs.readFileSync(file) : fs.readlinkSync(file, "buffer");
  const oid = crypto.createHash("sha1").update("blob " + content.length + "\0").update(content).digest("hex");
  return { mode: stat.isSymbolicLink() ? "120000" : stat.mode & 0o100 ? "100755" : "100644", oid };
}

const matches = (found: OnDisk, mode: string, oid: string) => (mode === "000000" ? !found : found?.mode === mode && found.oid === oid);

/** Returns why the file was left alone, or null when it now matches the wanted version. */
async function putBack(repo: Repo, entry: Entry, notSaved: string[]): Promise<string | null> {
  const file = path.join(repo.root, entry.path);
  if (linkOnTheWay(repo.root, entry.path)) return "a folder on the way is now a link";
  const found = onDisk(file);
  if (matches(found, entry.newMode, entry.newOid)) return null;
  if (!matches(found, entry.oldMode, entry.oldOid)) {
    if (!found) return "you deleted it after this turn";
    return entry.status === "D" || entry.status === "M" || entry.status === "T" ? "you changed it after this turn" : "something new is there now";
  }
  if (entry.status === "D") {
    if (isUnder(notSaved, entry.path)) return "it was already there before this turn, but no copy was saved";
    fs.unlinkSync(file);
    removeEmptyParents(repo.root, entry.path);
    return null;
  }
  const content = await git(repo, ["cat-file", "blob", entry.newOid]).then((r) => r.out, () => null);
  if (!content) return "the saved copy is gone";
  if (isStandIn(content)) return NOT_SHOWN;
  writeEntry(file, parseInt(entry.newMode, 8), content);
  return null;
}

/** Write through a temp file and rename, keeping the permissions an existing file already has. */
function writeEntry(file: string, mode: number, content: Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), ".stolos-" + crypto.randomBytes(6).toString("hex"));
  try {
    if (mode === 0o120000) fs.symlinkSync(content, temp);
    else {
      const executable = mode === 0o100755;
      fs.writeFileSync(temp, content, { flag: "wx", mode: executable ? 0o777 : 0o666 });
      const before = fs.lstatSync(file, { throwIfNoEntry: false });
      if (before?.isFile()) {
        const bits = before.mode & 0o777;
        fs.chmodSync(temp, executable ? bits | ((bits & 0o444) >> 2) : bits & ~0o111);
      }
    }
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function linkOnTheWay(root: string, file: string): boolean {
  let current = root;
  for (const part of file.split("/").slice(0, -1)) {
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return true;
  }
  return false;
}

function removeEmptyParents(root: string, file: string): void {
  for (let dir = path.dirname(file); dir !== "."; dir = path.dirname(dir)) {
    try {
      fs.rmdirSync(path.join(root, dir));
    } catch {
      return;
    }
  }
}
