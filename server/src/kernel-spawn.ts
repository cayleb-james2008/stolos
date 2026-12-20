import { spawn } from "node:child_process";

export type KernelRun = { status: number | null; stdout: string };

const MAX_OUTPUT_BYTES = 1024 * 1024;
const KILL_GRACE_MS = 100;

/** Run a Rattle bridge binary without blocking the event loop. Matches spawnSync's timeout and output cap. */
export function runKernelAsync(file: string, args: string[], timeoutMs: number): Promise<KernelRun> {
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(file, args, { stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      resolve({ status: null, stdout: "" });
      return;
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    let overflow = false;
    let timedOut = false;
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    const finish = (status: number | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ status, stdout: overflow ? "" : Buffer.concat(chunks).toString("utf8") });
    };

    timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // process already gone
      }
      const killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // process already gone
        }
        finish(null);
      }, KILL_GRACE_MS);
      killTimer.unref?.();
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on("data", (chunk: Buffer | string) => {
      if (overflow) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      bytes += buf.length;
      if (bytes > MAX_OUTPUT_BYTES) {
        overflow = true;
        chunks.length = 0;
        return;
      }
      chunks.push(buf);
    });
    child.on("error", () => finish(null));
    child.on("close", (code) => {
      finish(timedOut || overflow ? null : code);
    });
  });
}
