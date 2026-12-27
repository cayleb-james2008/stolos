// Per-engine bubblewrap overlay mounts for ACP engines.
// Keeps host configs/auth readable while discarding writes (logs, locks, SQLite queues) in tmpfs overlays.
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { canOverlay } from "./box-mounts.ts";
import type { EngineKind } from "./types.ts";

export type AcpBoxSpec = {
  engine: EngineKind;
  /** Per-run private host directory for engines needing isolated writable state (e.g., gemini). */
  runDir?: string;
  extraReadOnly?: { from: string; to: string }[];
  writableDirs?: string[];
};

export type AcpMountOpts = {
  home?: string;
  overlayCheck?: (dir: string) => boolean;
};

/** Resolve an executable path to its real target so bwrap never mounts onto a symlink destination. */
export function resolveRealExecutable(binPath: string): string {
  try {
    return lstatSync(binPath).isSymbolicLink() ? realpathSync(binPath) : binPath;
  } catch {
    return binPath;
  }
}

function overlayOrTmpfs(dir: string, check: (d: string) => boolean): string[] {
  if (existsSync(dir) && check(dir)) {
    return ["--overlay-src", dir, "--tmp-overlay", dir];
  }
  return ["--tmpfs", dir];
}

function safeRoBind(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  const realFrom = resolveRealExecutable(from);
  // Avoid mounting onto a symlink destination inside the box.
  if (to === from && realFrom !== from) {
    return ["--ro-bind-try", realFrom, realFrom];
  }
  return ["--ro-bind-try", realFrom, to];
}

/** Returns extra bubblewrap mount arguments for an ACP engine (inserted before --remount-ro $HOME). */
export function acpMounts(spec: AcpBoxSpec, opts?: AcpMountOpts): string[] {
  const home = opts?.home ?? homedir();
  const check = opts?.overlayCheck ?? canOverlay;
  const args: string[] = [];

  if (spec.engine === "opencode") {
    const runeCli = join(home, ".local/share/rune-opencode");
    if (existsSync(runeCli)) args.push("--ro-bind-try", runeCli, runeCli);
    const shareTarget = join(home, ".local/share/opencode");
    // NEVER overlay host ~/.config/opencode (prevents host plugins like fleet-opencode -> uv/PyTorch RAM bombs).
    args.push(
      "--tmpfs", join(home, ".config/opencode"),
      "--tmpfs", join(home, ".local/state/opencode"),
      "--size", String(256 * 1024 * 1024), "--tmpfs", join(home, ".cache/uv"),
    );
    // NEVER --tmp-overlay ~/.local/share/opencode (copies 14+ GB opencode.db into RAM tmpfs on first SQLite write).
    // Mirror box-claude.ts: bind host dir so SQLite WAL opens opencode.db directly with 0 RAM copy-up,
    // while hiding all non-DB subdirs behind tmpfs and non-DB/auth files behind /dev/null.
    if (existsSync(shareTarget)) {
      args.push("--bind", shareTarget, shareTarget);
      for (const ent of readdirSync(shareTarget, { withFileTypes: true })) {
        const entryPath = join(shareTarget, ent.name);
        if (ent.name === "bin" && ent.isDirectory()) { args.push("--ro-bind-try", entryPath, entryPath); continue; }
        if (ent.isDirectory()) { args.push("--tmpfs", entryPath); continue; }
        if (ent.isFile() && !/^opencode\.db(?:-wal|-shm)?$|^auth\.json$/.test(ent.name)) {
          args.push("--ro-bind", "/dev/null", entryPath);
        }
      }
    } else if (spec.runDir) {
      const isolated = join(spec.runDir, "opencode-share");
      mkdirSync(isolated, { recursive: true, mode: 0o700 });
      args.push("--bind", isolated, shareTarget);
    } else {
      args.push("--tmpfs", shareTarget);
    }
  } else if (spec.engine === "codex") {
    args.push(...overlayOrTmpfs(join(home, ".codex"), check));
  } else if (spec.engine === "pi") {
    args.push(...overlayOrTmpfs(join(home, ".pi"), check));
  } else if (spec.engine === "gemini") {
    // NEVER mount host ~/.gemini (keeps ~/.gemini/antigravity isolated from agent runs).
    const target = join(home, ".gemini");
    if (spec.runDir) {
      const isolated = join(spec.runDir, "gemini");
      mkdirSync(isolated, { recursive: true, mode: 0o700 });
      args.push("--bind", isolated, target);
    } else {
      args.push("--tmpfs", target);
    }
  } else if (spec.engine === "claude") {
    // ~/.claude login/config isolation is handled by box-claude.ts (spec.claude).
    // Resolve any extra executable binds below without mounting onto symlinks.
  }

  for (const dir of spec.writableDirs ?? []) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    args.push("--bind", dir, dir);
  }
  for (const { from, to } of spec.extraReadOnly ?? []) {
    args.push(...safeRoBind(from, to));
  }
  return args;
}
