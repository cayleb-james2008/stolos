import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";

export function resolveFxPath(): string {
  const candidates = [process.env.FLEET_IDE_FX, path.join(os.homedir(), ".local", "bin", "fx"), "/usr/local/bin/fx", "/usr/bin/fx"];
  for (const c of candidates) if (c && isRunnable(c)) return c;
  return "fx";
}

function isRunnable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** True when the configured fx exists and can be run (being signed in is fx's own business). */
export function fxReady(fxPath: string): boolean {
  if (fxPath.includes("/")) return isRunnable(fxPath);
  return (process.env.PATH || "").split(":").filter(Boolean).some((d) => isRunnable(path.join(d, fxPath)));
}

export function fxVersion(fxPath: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(fxPath, ["--version"], { timeout: 2500, killSignal: "SIGKILL" }, (_err, stdout) => {
      resolve(/(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.]+)?)/.exec(String(stdout))?.[1] ?? null);
    });
  });
}

/** Built-in providers supported by fx 0.0.21+. */
export const FX_BUILTIN_PROVIDERS = ["codex", "google", "grok", "gateway"] as const;
