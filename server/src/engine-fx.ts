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

export function probeFxVersion(fxPath: string, setVersion: (version: string) => void): void {
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(fxPath, ["--version"], { stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return;
  }
  let out = "";
  const timer = setTimeout(() => {
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore
    }
  }, 2500);
  timer.unref?.();
  child.stdout?.on("data", (d: Buffer) => {
    out += d.toString();
  });
  child.on("error", () => clearTimeout(timer));
  child.on("close", () => {
    clearTimeout(timer);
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

export function systemPromptFor(project: { name: string; path: string }): Array<{ type: "text"; text: string }> {
  // fx's ACP server takes systemPrompt as text content blocks (append is the only mode).
  return [{ type: "text", text: buildSystemPrompt(project.name, project.path) }];
}
