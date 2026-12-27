// One list of what counts as a secret file, shared by the box (which hides them) and the snapshots (which never store them).
// Names only: nothing here opens a file.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const TEMPLATE_ENV = /\.(example|sample|template|dist)$/;
// Formats that hold keys or saved logins.
const CONTAINER = /\.(p12|pfx|kdbx|keystore|jks|ppk)$|^cookies\.(sqlite|txt|json)$/;
const SECRET_FILENAMES = new Set([".netrc", ".npmrc", "credentials.json", "auth.json", "key.json", "keys.json", "wallet.json"]);
const KEY_WORDS = new Set("key keys secret secrets credential credentials wallet wallets password passwords keystore keyring keyrings gnupg restricted mnemonic".split(" "));
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|rs|go|java|kt|swift|c|h|cc|cpp|hpp|cs|lua|luau|rb|php|sh|css|rt|zig|scala)$/;
// A word in the name of a picture, sound, film or font ("secret_boss.png") says nothing about keys.
const MEDIA = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico|tiff?|psd|ase|aseprite|wav|mp3|ogg|opus|flac|m4a|aac|mp4|webm|mov|mkv|avi|ttf|otf|woff2?|eot)$/;
export const isMedia = (name: string) => MEDIA.test(name.toLowerCase());
const isCode = (name: string) => CODE.test(name.toLowerCase());
const SSH_KEY = /^id_(rsa|dsa|ecdsa|ed25519|xmss)(_sk)?([-_][\w-]+)?(\.(bak|old))?$/;

const words = (name: string) => name.toLowerCase().replace(/^\./, "").split(/[^a-z0-9]+/);
const hasKeyWord = (name: string) => words(name).some((word) => KEY_WORDS.has(word));
/** A text file somebody pasted a key into: "site-key.txt", "my token.txt". Not "tokens.txt", which is a list of words. */
const isPastedKey = (name: string) => /\.txt$/i.test(name) && (hasKeyWord(name) || words(name).includes("token"));

const baseName = (name: string) => name.slice(name.lastIndexOf("/") + 1).toLowerCase();

/** An env file. These are never shown to the agent, committed or not. */
export function isEnvFile(name: string): boolean {
  const base = baseName(name);
  return base === ".env" || (base.startsWith(".env.") && !TEMPLATE_ENV.test(base));
}

export function isSecretFile(name: string): boolean {
  const base = baseName(name);
  if (isEnvFile(base)) return true;
  if (base.startsWith(".env.")) return false;
  if (base.endsWith(".pem") || base.endsWith(".key")) return true;
  if (SECRET_FILENAMES.has(base) || CONTAINER.test(base)) return true;
  if (base.startsWith("service-account") && base.endsWith(".json")) return true;
  return SSH_KEY.test(base) || isPastedKey(base);
}

/** A folder whose name says it holds keys: `kalshi-keys`, `secrets`, `.gnupg`, `.ssh`. Not `keyboard` or `monkey`. */
export const isSecretFolder = (name: string): boolean => hasKeyWord(name) || name.toLowerCase() === ".ssh";

/** For a path inside a project (relative to it): a secret name, or anything but source code under a key folder. */
export function isSecretPath(relative: string): boolean {
  const folders = relative.split("/");
  const name = folders.pop()!;
  return isSecretFile(name) || (folders.some(isSecretFolder) && !isCode(name));
}

/** For a file outside the project, where a key word in the name is enough unless it is source code. */
export const isSecretOutside = (name: string): boolean =>
  isSecretFile(name) || (hasKeyWord(name) && !isCode(name) && !isMedia(name));

/** The config files of a `.git` folder and of its submodules, where remote addresses (and so tokens) live. */
export function gitConfigs(gitDir: string): string[] {
  const found = [path.join(gitDir, "config")];
  const modules = (dir: string, depth: number) => {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {}
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const child = path.join(dir, entry.name);
      // A submodule's name can hold slashes, so its folder may sit a few levels down.
      if (!fs.existsSync(path.join(child, "config"))) {
        if (depth < 3) modules(child, depth + 1);
      } else {
        found.push(path.join(child, "config"));
        modules(path.join(child, "modules"), depth + 1);
      }
    }
  };
  modules(path.join(gitDir, "modules"), 0);
  return found;
}

/**
 * The files (absolute paths) that the project's git tracks, env files excepted. A committed test key is in the
 * history anyway, so hiding it protects nothing. Empty when there is no git or git fails.
 */
export function committed(project: string, files: string[]): Set<string> {
  const root = path.resolve(project);
  const candidates = files.filter((file) => !isEnvFile(file));
  if (!candidates.length) return new Set();
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" };
  let out: string;
  try {
    out = execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "ls-files", "-z"], {
      cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024,
    });
  } catch {
    return new Set();
  }
  const tracked = new Set(out.split("\0"));
  return new Set(candidates.filter((file) => tracked.has(path.relative(root, file))));
}

const SKIP_DIRS = new Set(["node_modules", ".git", "target", "dist", "build", ".venv", "venv", ".next", "__pycache__"]);

/**
 * Absolute paths of secret-looking files under root. Stops at the time budget, so a huge folder gives a partial list.
 * `outside` is for folders that are not the project: key folders are listed with a trailing slash and not entered.
 */
export async function findSecretFiles(root: string, budgetMs: number, outside = false, report?: { complete: boolean }): Promise<string[]> {
  const deadline = performance.now() + budgetMs;
  const found: string[] = [];
  // Breadth first: what sits near the top is found even when the budget runs out.
  const queue = [path.resolve(root)];
  // Decided once per folder: a big project has tens of thousands of files.
  const keyFolders = new Set<string>();
  let i = 0;
  let unread = false;
  for (; i < queue.length && performance.now() < deadline; i++) {
    const dir = queue[i]!;
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (error) {
      // Gone, or closed to this user (and so to the box) is fine; anything else may hide a key.
      if (!["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) unread = true;
      continue;
    }
    for (const entry of entries) {
      const full = (dir === path.sep ? "" : dir) + path.sep + entry.name;
      if (entry.isDirectory()) {
        if (outside && entry.name === ".git") found.push(...gitConfigs(full));
        else if (outside && isSecretFolder(entry.name)) found.push(full + path.sep);
        else if (!SKIP_DIRS.has(entry.name)) {
          queue.push(full);
          if (keyFolders.has(dir) || isSecretFolder(entry.name)) keyFolders.add(full);
        }
        continue;
      }
      const target = entry.isSymbolicLink() ? await follow(full) : null;
      if (outside && target?.stat.isDirectory() && isSecretFolder(entry.name)) found.push(target.path + path.sep);
      else if (outside ? isSecretOutside(entry.name) : isSecretFile(entry.name) || (keyFolders.has(dir) && !isCode(entry.name))) {
        if (entry.isFile() || target?.stat.isFile()) found.push(full);
        // Elsewhere the link's target is just a file with an ordinary name.
        if (outside && target?.stat.isFile()) found.push(target.path);
      }
    }
  }
  if (report) report.complete = i === queue.length && !unread;
  return found;
}

async function follow(link: string): Promise<{ path: string; stat: fs.Stats } | null> {
  try {
    const real = await fs.promises.realpath(link);
    return { path: real, stat: await fs.promises.stat(real) };
  } catch {
    return null;
  }
}
