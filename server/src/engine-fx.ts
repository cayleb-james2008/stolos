import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { buildSystemPrompt } from "./method.ts";

export function resolveFxPath(): string {
  const candidates = [
    process.env.FLEET_IDE_FX,
    path.join(os.homedir(), ".local", "bin", "fx"),
    "/usr/local/bin/fx",
    "/usr/bin/fx",
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    try {
      fs.accessSync(c, fs.constants.X_OK);
      if (fs.statSync(c).isFile()) return c;
    } catch {
      // keep looking
    }
  }
  return "fx";
}

const PROBE_TIMEOUT_MS = 2500;
const PROBE_KILL_GRACE_MS = 1500;

export function probeFxVersion(fxPath: string, setVersion: (version: string) => void): void {
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(fxPath, ["--version"], { stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return;
  }
  let out = "";
  let termTimer: ReturnType<typeof setTimeout> | null = null;
  let killTimer: ReturnType<typeof setTimeout> | null = null;
  const clearTimers = () => {
    if (termTimer) clearTimeout(termTimer);
    if (killTimer) clearTimeout(killTimer);
    termTimer = null;
    killTimer = null;
  };
  termTimer = setTimeout(() => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore
    }
    // Keep the kill timer referenced while waiting for a stubborn probe child to exit.
    killTimer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }, PROBE_KILL_GRACE_MS);
  }, PROBE_TIMEOUT_MS);
  termTimer.unref?.();
  child.stdout?.on("data", (d: Buffer) => {
    out += d.toString();
  });
  child.on("error", clearTimers);
  child.on("close", () => {
    clearTimers();
    const m = /(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.]+)?)/.exec(out.trim());
    if (m) setVersion(m[1]);
  });
}

/** True when the configured fx binary exists and is executable (login state is fx's own). */
export function isFxReady(fxPath: string): boolean {
  const candidates = fxPath.includes("/")
    ? [fxPath]
    : (process.env.PATH || "").split(":").filter(Boolean).map((d) => path.join(d, fxPath));
  return candidates.some((c) => {
    try {
      if (!fs.statSync(c).isFile()) return false;
      fs.accessSync(c, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

export function systemPromptFor(
  project: { name: string; path: string },
  vaultPath?: string | null,
  recentRuns?: string,
): Array<{ type: "text"; text: string }> {
  // fx's ACP server takes systemPrompt as text content blocks (append is the only mode).
  return [{ type: "text", text: buildSystemPrompt(project.name, project.path, { vaultPath, recentRuns }) }];
}
