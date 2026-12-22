// His other folders. Only those a box has a use for are shown, each only once its secrets are known: secret files
// get an empty file laid over them, key folders an empty opaque folder. A full scan finds them at any depth now and then;
// a shallow folder index catches new ones at every start.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir, setPriority } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { createInterface } from "node:readline";
import { cover, layerOf } from "./box-cover.ts";
import { inside } from "./box-git.ts";
import { canOverlay, COVER_LIMIT, coverAround } from "./box-mounts.ts";
import { gitConfigs, isSecretFolder, isSecretOutside } from "./secret-files.ts";

// ---- a folder index, re-read only where a folder changed (the project has one too) ----

type Dir = { stamp: string; mtime: number; read: number; secrets: string[]; subs: string[] };
export type Index = {
  dirs: Map<string, Dir>;
  pending: [path: string, depth: number][];
  depths: Map<string, number>;
  rules: Rules;
};
type Rules = {
  skip: Set<string>;
  file: (path: string, name: string) => boolean;
  folder?: (name: string) => boolean; // hidden whole, never entered
  links?: boolean; // report where a listed link points too
  descend?: (depth: number, names: string[]) => boolean;
};

export const newIndex = (root: string, rules: Rules): Index => ({ dirs: new Map(), pending: [[root, 0]], depths: new Map(), rules });

const stampOf = (path: string) => {
  const at = statSync(path, { throwIfNoEntry: false });
  return at ? { stamp: `${at.mtimeMs}:${at.ino}`, mtime: at.mtimeMs } : null;
};

function readFolder(index: Index, path: string, depth: number): void {
  try {
    const read = Date.now();
    const at = stampOf(path)!;
    const entries = readdirSync(path, { withFileTypes: true });
    const rules = index.rules;
    const down = rules.descend?.(depth, entries.map((entry) => entry.name)) ?? true;
    const dir: Dir = { ...at, read, secrets: [], subs: [] };
    const before = new Set(index.dirs.get(path)?.subs);
    for (const entry of entries) {
      const child = join(path, entry.name);
      if (!entry.isDirectory()) {
        if (entry.isSymbolicLink() && rules.folder?.(entry.name) && statSync(child, { throwIfNoEntry: false })?.isDirectory()) {
          dir.secrets.push(realpathSync(child) + sep);
        } else if (rules.file(child, entry.name)) {
          dir.secrets.push(child);
          const target = rules.links && entry.isSymbolicLink() && statSync(child, { throwIfNoEntry: false })?.isFile();
          if (target) dir.secrets.push(realpathSync(child));
        }
      } else if (entry.name === ".git") dir.secrets.push(...gitConfigs(child));
      else if (rules.folder?.(entry.name)) dir.secrets.push(child + sep);
      else if (down && !rules.skip.has(entry.name)) {
        dir.subs.push(child);
        if (!before.has(child)) index.pending.push([child, depth + 1]);
      }
    }
    index.dirs.set(path, dir);
    index.depths.set(path, depth);
  } catch {
    index.dirs.delete(path);
  }
}

export function drain(index: Index, budgetMs: number): void {
  const end = Date.now() + budgetMs;
  while (index.pending.length && Date.now() < end) readFolder(index, ...index.pending.pop()!);
}

export function refresh(index: Index, budgetMs: number): string[] {
  for (const [path, dir] of index.dirs) {
    // A folder written in the same clock tick it was read could hide a later file.
    if (stampOf(path)?.stamp !== dir.stamp || dir.read - dir.mtime < 20) readFolder(index, path, index.depths.get(path)!);
  }
  drain(index, budgetMs);
  const secrets: string[] = [];
  for (const dir of index.dirs.values()) if (dir.secrets.length) secrets.push(...dir.secrets);
  return secrets;
}

// ---- his other folders ----

/** How long a full scan of one folder may take, in a niced process of its own. */
export const scanLimits = { ms: 10 * 60_000 };
const HOME_STALE = 30 * 60_000;
const HOME_WAIT = 500;
// The same list the full scan skips.
const SKIP = new Set(["node_modules", ".git", "target", "dist", "build", ".venv", "venv", ".next", "__pycache__"]);
// Two levels everywhere, a third inside projects: about 7 ms of checking per start. All of depth 3 cost 25 ms.
const PROJECT_MARKS = [".git", "package.json", "Cargo.toml", "pyproject.toml", "go.mod"];
const shallow = (depth: number, names: string[]) => depth < 2 || (depth === 2 && PROJECT_MARKS.some((mark) => names.includes(mark)));
const START_BUDGET = 50;
const USUAL = ["Desktop", "Documents", "Downloads", "Music", "Pictures", "Videos"];

type Home = {
  home: string;
  known: Map<string, string[]>; // from the full scan; a key folder ends in a slash
  linked: Set<string>; // targets of secret-named links that lie in another top folder
  indexes: Map<string, { index: Index; covered: Set<string> }>;
  scans: Map<string, Promise<void>>; // running now
  scanned: Map<string, number>;
  wanted: Set<string>; // every folder a box has asked for
};
let others: Home | null = null;

const listFile = (home: string) => join(home, ".cache", "stolos", "box-scanned.json"); // only folders whose scan finished

// A layer on top of the blanks, for folders that must stay reachable inside a key folder (the project does).
// It holds only the way down to them, so their neighbours stay hidden.
function wayThrough(home: string, folder: string, reach: string[], covered: Set<string>): string | null {
  const blocked = reach.filter((path) => {
    for (let dir = path; dir !== folder && inside(dir, folder); dir = dirname(dir)) if (covered.has(dir + sep)) return true;
    return false;
  });
  if (!blocked.length) return null;
  const layer = join(home, ".cache", "stolos", "through", createHash("sha1").update([folder, ...blocked].join("\0")).digest("hex"));
  for (const path of blocked) mkdirSync(join(layer, relative(folder, path)), { recursive: true });
  return layer;
}

const strays = (state: Home, folder: string, secrets: string[]) => {
  for (const secret of secrets) if (!inside(secret, folder)) state.linked.add(secret);
};

function record(state: Home, folder: string, secrets: string[]): void {
  state.known.set(folder, secrets);
  strays(state, folder, secrets);
}

function homeState(): Home {
  const home = homedir();
  if (others?.home === home) return others;
  others = { home, known: new Map(), linked: new Set(), indexes: new Map(), scans: new Map(), scanned: new Map(), wanted: new Set() };
  try {
    // The cover trees were written before this list, so they need no rebuilding here.
    for (const [folder, secrets] of Object.entries(JSON.parse(readFileSync(listFile(home), "utf8")) as Record<string, string[]>)) {
      record(others, folder, secrets);
    }
  } catch {}
  return others;
}

export function topFolders(home: string): { real: string[]; links: string[] } {
  const real: string[] = [];
  const links: string[] = [];
  for (const entry of readdirSync(home, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) real.push(join(home, entry.name));
    else if (entry.isSymbolicLink()) links.push(join(home, entry.name));
  }
  return { real, links };
}

/** The top folders a box on `project` has a use for. The rest of his home does not exist in it. */
export function shownFolders(project: string, reads: string[] = []): string[] {
  const home = homedir();
  const real = new Set(topFolders(home).real);
  const wanted = USUAL.map((name) => join(home, name));
  for (const path of [project, ...reads]) {
    const top = join(home, relative(home, path).split(sep)[0]!);
    // The project has its own mount.
    if (inside(path, home) && top !== project) wanted.push(top);
  }
  return [...new Set(wanted)].filter((folder) => real.has(folder) && !isSecretFolder(folder.slice(home.length + 1)));
}

const withAgents = (home: string, folders: string[]) => {
  const agents = join(home, ".agents");
  return existsSync(agents) ? [...folders, agents] : folders;
};

function indexOf(state: Home, folder: string) {
  let entry = state.indexes.get(folder);
  if (!entry) {
    const index = newIndex(folder, { skip: SKIP, file: (_path, name) => isSecretOutside(name), folder: isSecretFolder, descend: shallow, links: true });
    state.indexes.set(folder, (entry = { index, covered: new Set(state.known.get(folder)) }));
  }
  return entry;
}

// The walk runs in a process of its own: over millions of files it needs hundreds of MB, given back when it exits.
// It also writes the cover tree, thousands of files that would otherwise stall the app.
const SCANNER = `import { findSecretFiles } from ${JSON.stringify(new URL("./secret-files.ts", import.meta.url).href)};
import { cover } from ${JSON.stringify(new URL("./box-cover.ts", import.meta.url).href)};
const [budget, home, ...roots] = process.argv.slice(1);
await Promise.all(roots.map(async (root) => {
  const report = { complete: false };
  const secrets = await findSecretFiles(root, Number(budget), true, report);
  if (report.complete) cover(home, root, secrets);
  console.log(JSON.stringify([root, secrets, report.complete]));
}));`;

function walk(home: string, roots: string[], found: (root: string, secrets: string[], complete: boolean) => void): Promise<void> {
  const child = spawn(process.execPath, ["--input-type=module", "-e", SCANNER, String(scanLimits.ms), home, ...roots], { stdio: ["ignore", "pipe", "ignore"] });
  try {
    setPriority(child.pid!, 10);
  } catch {}
  createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      found(...(JSON.parse(line) as [string, string[], boolean]));
    } catch {} // not reported, so it stays hidden
  });
  return new Promise((done) => child.on("error", () => done()).on("close", () => done()));
}

/** Starts a scan of the folders that were never scanned or not lately; resolves when all of `roots` are done. */
function scan(state: Home, roots: string[]): Promise<unknown> {
  for (const root of roots) state.wanted.add(root);
  const due = roots.filter((root) => !state.scans.has(root) && Date.now() - (state.scanned.get(root) ?? 0) > HOME_STALE);
  if (due.length) {
    const running = walk(state.home, due, (root, secrets, complete) => {
      // A folder that could not be looked through to the end is not shown, whatever an older scan said.
      if (!complete) return void state.known.delete(root);
      record(state, root, secrets);
      const entry = state.indexes.get(root);
      for (const secret of secrets) entry?.covered.add(secret);
    }).then(() => {
      for (const root of due) {
        state.scans.delete(root);
        state.scanned.set(root, Date.now());
      }
      try {
        mkdirSync(dirname(listFile(state.home)), { recursive: true });
        writeFileSync(listFile(state.home), JSON.stringify(Object.fromEntries(state.known)), { mode: 0o600 });
      } catch {}
    });
    for (const root of due) state.scans.set(root, running);
  }
  return Promise.all(roots.map((root) => state.scans.get(root)));
}

/** His folders a box asked for and does not show yet, for "still looking through Work". */
export function stillLooking(): string[] {
  const state = homeState();
  return [...state.wanted].filter((root) => !state.known.has(root)).map((root) => relative(state.home, root));
}

/** The slow first passes, without holding the event loop: the scan in its own process, the index in short turns. */
export async function prepareHome(folders: string[]): Promise<void> {
  const state = homeState();
  const roots = withAgents(state.home, folders);
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([scan(state, roots), new Promise<void>((done) => (timer = setTimeout(done, HOME_WAIT)))]);
  clearTimeout(timer);
  for (const folder of roots) {
    const { index } = indexOf(state, folder);
    while (index.pending.length) {
      drain(index, 10);
      await new Promise((done) => setImmediate(done));
    }
  }
}

/** For one box start: the mounts that show a folder, or null while it cannot be shown safely. */
export function folderMounts(folders: string[], reach: string[]): (folder: string) => string[][] | null {
  const state = homeState();
  const roots = withAgents(state.home, folders);
  void scan(state, roots);
  const end = Date.now() + START_BUDGET;
  // All folders are looked through before any is mounted: a link in one can name a secret in another.
  const found = new Map<string, string[]>();
  for (const folder of roots) {
    if (!state.known.has(folder)) continue;
    const secrets = refresh(indexOf(state, folder).index, end - Date.now());
    found.set(folder, secrets);
    strays(state, folder, secrets);
  }
  const left = { covers: COVER_LIMIT };
  return (folder) => {
    const fresh = found.get(folder);
    if (!fresh) return null;
    const { index, covered } = indexOf(state, folder);
    if (index.pending.length) return null; // more new folders than one start can read
    const added = [...fresh, ...state.linked].filter((secret) => inside(secret, folder) && !covered.has(secret));
    if (added.length) cover(state.home, folder, added);
    for (const secret of added) covered.add(secret);
    if (!covered.size) return [["--ro-bind-try", folder, folder]];
    const layer = layerOf(state.home, folder);
    if (!existsSync(layer)) cover(state.home, folder, covered);
    // A drive mounted inside, or a filesystem no overlay can lie on.
    if (!canOverlay(folder)) return coverAround(folder, layer, covered, reach, left);
    const through = wayThrough(state.home, folder, reach, covered);
    const top = through ? ["--overlay-src", through] : [];
    return [["--overlay-src", folder, "--overlay-src", layer, ...top, "--ro-overlay", folder]];
  };
}
