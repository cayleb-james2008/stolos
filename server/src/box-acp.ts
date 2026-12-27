// Per-engine bubblewrap isolation mounts for ACP engines.
// Keeps host auth readable while isolating configs/plugins/MCPs/caches so host plugins cannot explode RAM tmpfs.
import { existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { EngineKind } from "./types.ts";

export type AcpBoxSpec = {
  engine: EngineKind;
  /** Per-run private host directory for engines needing isolated writable state (e.g., gemini, codex, pi). */
  runDir?: string;
  extraReadOnly?: { from: string; to: string }[];
  writableDirs?: string[];
};

export type AcpMountOpts = {
  home?: string;
  overlayCheck?: (dir: string) => boolean;
};

const UV_TMPFS_CAP = String(256 * 1024 * 1024);
const SYSTEM_PREFIXES = ["/etc", "/usr", "/bin", "/sbin", "/lib", "/lib64", "/proc", "/dev", "/run"];
const ALLOWED_OC_SHARE_FILE = /^opencode\.db(?:-wal|-shm)?$|^auth\.json$/;

/** Resolve an executable path to its real target so bwrap never mounts onto a symlink destination. */
export function resolveRealExecutable(binPath: string): string {
  try {
    return lstatSync(binPath).isSymbolicLink() ? realpathSync(binPath) : binPath;
  } catch {
    return binPath;
  }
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

function isolatedDir(runDir: string | undefined, sub: string, target: string): string[] {
  if (runDir) {
    const isolated = join(runDir, sub);
    mkdirSync(isolated, { recursive: true, mode: 0o700 });
    return ["--bind", isolated, target];
  }
  return ["--tmpfs", target];
}

/** Returns extra bubblewrap mount arguments for an ACP engine (inserted before --remount-ro $HOME). */
export function acpMounts(spec: AcpBoxSpec, opts?: AcpMountOpts): string[] {
  const home = opts?.home ?? homedir();
  // Cap uv & harness cache tmpfs across ALL ACP engines so no child tool can ever unpack multi-GB downloads into RAM.
  const args: string[] = [
    "--size", UV_TMPFS_CAP, "--tmpfs", join(home, ".cache/uv"),
    "--size", UV_TMPFS_CAP, "--tmpfs", join(home, ".local/share/unified-agent-harness"),
  ];

  if (spec.engine === "opencode") {
    const runeCli = join(home, ".local/share/rune-opencode");
    if (existsSync(runeCli)) args.push("--ro-bind-try", runeCli, runeCli);
    const shareTarget = join(home, ".local/share/opencode");
    // NEVER overlay host ~/.config/opencode (prevents host plugins like fleet-opencode -> uv/PyTorch RAM bombs).
    args.push("--tmpfs", join(home, ".config/opencode"), "--tmpfs", join(home, ".local/state/opencode"));
    // NEVER --tmp-overlay ~/.local/share/opencode (copies 14+ GB opencode.db into RAM tmpfs on first SQLite write).
    if (existsSync(shareTarget)) {
      args.push("--bind", shareTarget, shareTarget);
      for (const ent of readdirSync(shareTarget, { withFileTypes: true })) {
        const entryPath = join(shareTarget, ent.name);
        if (ent.name === "bin" && ent.isDirectory()) { args.push("--ro-bind-try", entryPath, entryPath); continue; }
        if (ent.isDirectory()) { args.push("--tmpfs", entryPath); continue; }
        if (ent.isFile() && !ALLOWED_OC_SHARE_FILE.test(ent.name)) {
          args.push("--ro-bind", "/dev/null", entryPath);
        } else if (ent.isSymbolicLink() && !ALLOWED_OC_SHARE_FILE.test(ent.name)) {
          // bwrap rejects mounting onto a symlink destination; mask the resolved non-system target instead.
          try {
            const target = realpathSync(entryPath);
            if (target === shareTarget || SYSTEM_PREFIXES.some((p) => target === p || target.startsWith(p + "/"))) continue;
            const st = statSync(target);
            if (st.isDirectory()) args.push("--tmpfs", target);
            else if (st.isFile()) args.push("--ro-bind", "/dev/null", target);
          } catch { /* dangling symlink */ }
        }
      }
    } else {
      args.push(...isolatedDir(spec.runDir, "opencode-share", shareTarget));
    }
  } else if (spec.engine === "codex") {
    // NEVER overlay host ~/.codex/config.toml (spawns raw host MCPs like harness.py -> 13.9 GiB uv/PyTorch in tmpfs).
    const target = join(home, ".codex");
    args.push(...isolatedDir(spec.runDir, "codex", target));
    for (const rel of ["auth.json", "models_cache.json"]) {
      const src = join(target, rel);
      if (existsSync(src)) args.push("--ro-bind-try", resolveRealExecutable(src), src);
    }
  } else if (spec.engine === "pi") {
    // NEVER overlay host ~/.pi plugins/MCPs; expose only auth.json inside a clean isolated directory.
    const target = join(home, ".pi");
    args.push(...isolatedDir(spec.runDir, "pi", target));
    const auth = join(target, "agent", "auth.json");
    if (existsSync(auth)) args.push("--ro-bind-try", resolveRealExecutable(auth), auth);
  } else if (spec.engine === "gemini") {
    // NEVER mount host ~/.gemini (keeps ~/.gemini/antigravity isolated from agent runs).
    args.push(...isolatedDir(spec.runDir, "gemini", join(home, ".gemini")));
  } else if (spec.engine === "claude") {
    // ~/.claude login/config isolation is handled by box-claude.ts (spec.claude).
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
