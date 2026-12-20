import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function uid(prefix: string): string {
  return prefix + "_" + crypto.randomBytes(6).toString("hex");
}

export function sha256(data: string | Buffer): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function expandHome(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Resolve every symlink component, including dangling links, before checking confinement. */
function resolveWithSymlinks(abs: string, depth: number): string | null {
  if (depth > 40) return null;
  let cur = abs;
  const tail: string[] = [];
  let st: fs.Stats | null = null;
  while (true) {
    try {
      st = fs.lstatSync(cur);
      break;
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) return null;
      tail.unshift(path.basename(cur));
      cur = parent;
    }
  }
  if (!st) return null;
  if (st.isSymbolicLink()) {
    let link: string;
    try {
      link = fs.readlinkSync(cur);
    } catch {
      return null;
    }
    const target = path.resolve(path.dirname(cur), link);
    return resolveWithSymlinks(tail.length ? path.join(target, ...tail) : target, depth + 1);
  }
  let real: string;
  try {
    real = fs.realpathSync(cur);
  } catch {
    return null;
  }
  return tail.length ? path.join(real, ...tail) : real;
}

/** Resolve a user-supplied path and make sure it stays inside root. Returns null if it escapes.
 *  Resolves symlinked ancestors and dangling symlinks so a link inside the workspace cannot be
 *  used to read or create files outside it. */
export function resolveWithin(root: string, candidate: string): string | null {
  try {
    const realRoot = fs.realpathSync(root);
    const abs = path.resolve(realRoot, candidate);
    const real = resolveWithSymlinks(abs, 0);
    if (!real) return null;
    const normalized = path.normalize(real);
    if (normalized === realRoot) return normalized;
    if (!normalized.startsWith(realRoot + path.sep)) return null;
    return normalized;
  } catch {
    return null;
  }
}

/** Open a path without following a symlink in the final component where the platform supports it. */
export function openNoFollowSync(absPath: string, flags: number, mode?: number): number {
  const nofollow = fs.constants.O_NOFOLLOW;
  const effectiveFlags = typeof nofollow === "number" ? flags | nofollow : flags;
  try {
    return mode === undefined ? fs.openSync(absPath, effectiveFlags) : fs.openSync(absPath, effectiveFlags, mode);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ELOOP") {
      throw Object.assign(new Error("Symbolic link refused: " + path.basename(absPath)), { code: "ELOOP", status: 400 });
    }
    throw err;
  }
}

/** Open a regular file for reading without following a symlink, with its fstat. The non-blocking
 *  open lets FIFOs and other special files be rejected before any read can hang the daemon. */
export function openReadFileNoFollow(absPath: string): { fd: number; stat: fs.Stats } {
  const nonblock = typeof fs.constants.O_NONBLOCK === "number" ? fs.constants.O_NONBLOCK : 0;
  const fd = openNoFollowSync(absPath, fs.constants.O_RDONLY | nonblock);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw Object.assign(new Error("Not a regular file"), { status: 400 });
    return { fd, stat };
  } catch (err) {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore
    }
    throw err;
  }
}

/** Read up to `length` bytes from an already-open descriptor starting at offset 0. */
export function readBytesFromFd(fd: number, length: number): Buffer {
  const buf = Buffer.alloc(Math.max(0, length));
  let read = 0;
  while (read < buf.length) {
    const n = fs.readSync(fd, buf, read, buf.length - read, read);
    if (n <= 0) break;
    read += n;
  }
  return buf.subarray(0, read);
}

const SECRET_DIRS = new Set([
  ".ssh", ".gnupg", ".aws", ".kube", ".docker", ".talos-wallet", ".bifrost", ".mahoraga-backup",
  ".hermes", ".password-store", ".git",
]);
const SECRET_FILES = new Set([
  "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".netrc", "credentials", "credentials.json", ".npmrc",
  ".pypirc", ".git-credentials", ".htpasswd", "key.json", "keys.json",
]);
const SECRET_EXT = /\.(pem|key|p12|pfx|jks|keystore)$/i;

/** Path sequences that are secret stores even when their segments are generic folder names
 *  (for example GitHub CLI's `~/.config/gh` hosts and token store). */
const SECRET_SEQUENCES: string[][] = [[".config", "gh"]];

function hasSecretSequence(parts: string[]): boolean {
  const lower = parts.map((seg) => seg.toLowerCase());
  return SECRET_SEQUENCES.some((seq) =>
    lower.some((_, i) => seq.every((seg, j) => lower[i + j] === seg)),
  );
}

function hasSecretDirSegment(absPath: string): boolean {
  const parts = path.resolve(absPath).split(path.sep).filter(Boolean);
  return hasSecretSequence(parts) || parts.some((seg) => {
    const lower = seg.toLowerCase();
    return lower === ".env" || lower.startsWith(".env") || SECRET_DIRS.has(lower);
  });
}

/** True when a workspace root itself is equal to or inside a secret directory, checking both the
 *  normalized lexical path and its symlink-resolved target so a linked root cannot bypass it. */
export function isSecretWorkspaceRoot(folder: string): boolean {
  const abs = path.resolve(expandHome(folder.trim()));
  if (hasSecretDirSegment(abs)) return true;
  let resolved: string | null = null;
  try {
    resolved = fs.realpathSync(abs);
  } catch {
    try {
      resolved = resolveWithSymlinks(abs, 0);
    } catch {
      resolved = null;
    }
  }
  return Boolean(resolved && hasSecretDirSegment(resolved));
}

// owner(2026-12-14): "Never read, copy, print or delete .env* files, credential files, keys, tokens, credential
// or wallet stores or private databases." Shared by the client fs API, previews, search and snapshots.
export function isSecretWorkspacePath(projectRoot: string, absPath: string): boolean {
  const rel = path.relative(projectRoot, absPath);
  const parts = rel.split(path.sep).filter(Boolean);
  if (hasSecretSequence(parts) || hasSecretSequence(path.resolve(absPath).split(path.sep).filter(Boolean))) return true;
  for (const seg of parts) {
    const lower = seg.toLowerCase();
    if (lower === ".env" || lower.startsWith(".env")) return true;
    if (SECRET_DIRS.has(lower)) return true;
  }
  const base = (parts[parts.length - 1] || "").toLowerCase();
  if (SECRET_FILES.has(base)) return true;
  if (SECRET_EXT.test(base)) return true;
  // Credential-shaped data files (auth.ts source code stays readable; auth.json does not).
  if (/^[a-z0-9._-]*(secrets?|client_secret|service[-_]account|auth|wallet|mnemonic|tokens?|credentials?|passwd|password|api[-_]?key|access[-_]?key|private[-_]?key|private|seed)[a-z0-9._-]*\.(json|ya?ml|toml|txt|ini|dat|db|sqlite3?|env)$/.test(base)) return true;
  return false;
}

/** Write-side mirror of the read guard: block when either the resolved target or the requested
 *  lexical path is secret (a secret-named symlink to a visible target must not bypass it). */
export function isSecretWriteBlocked(projectRoot: string, resolvedAbs: string, requestedPath?: string): boolean {
  if (isSecretWorkspacePath(projectRoot, resolvedAbs)) return true;
  if (requestedPath) {
    const lexical = path.resolve(projectRoot, requestedPath);
    if (isSecretWorkspacePath(projectRoot, lexical)) return true;
  }
  return false;
}

/** Create (or tighten) a private data directory. Existing directories are chmodded to 0700 on
 *  a best-effort basis; a permission error must not stop startup or logging. */
export function ensurePrivateDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // Existing directory may not be ours or the filesystem may refuse chmod; keep going.
  }
}

/** Write a private data file with mode 0600 regardless of umask. Best-effort chmod also tightens
 *  a stale wide file when the caller overwrites it. */
export function writePrivateFileSync(file: string, data: string | Buffer, flag = "w"): void {
  fs.writeFileSync(file, data, { mode: 0o600, flag });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // The create mode is already 0600; chmod only helps legacy wide files.
  }
}

/** Append to a private data file, creating it as 0600 and tightening a legacy wide file. */
export function appendPrivateFileSync(file: string, data: string): void {
  fs.appendFileSync(file, data, { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // The create mode is already 0600; chmod only helps legacy wide files.
  }
}

/** Create a temp request file the bridge binaries can read without exposing it to other users.
 *  The dir is tightened to owner-only even when it already existed, and the file is created
 *  exclusively at 0600 then chmodded so a narrow/wide umask or old file cannot change the mode. */
export function writePrivateTempFile(dir: string, prefix: string, content: string): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  const file = path.join(dir, prefix + "-" + Date.now() + "-" + crypto.randomBytes(3).toString("hex") + ".txt");
  fs.writeFileSync(file, content, { mode: 0o600, flag: "wx" });
  fs.chmodSync(file, 0o600);
  return file;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function oneLine(text: string, max = 240): string {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export function safeJsonParse<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
