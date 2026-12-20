import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

const MAX_ACP_LINE = 16 * 1024 * 1024;

type Pending = {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
  cleanup?: () => void;
};

/** Small JSON-RPC 2.0 client for an `fx acp` child process (newline-delimited JSON over stdio). */
export class AcpConn {
  proc: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private lineBuf = "";
  private decoder = new StringDecoder("utf8");
  private closing = false;
  exited = false;

  onNotification?: (method: string, params: any) => void;
  onRequest?: (method: string, params: any, id: number) => void;
  onExit?: (code: number | null, signal: NodeJS.Signals | null) => void;
  onLog?: (line: string) => void;

  constructor(opts: { command: string; args: string[]; cwd: string; env?: NodeJS.ProcessEnv; onLog?: (line: string) => void }) {
    this.onLog = opts.onLog;
    this.proc = spawn(opts.command, opts.args, {
      cwd: opts.cwd,
      env: opts.env || process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc.stdout.on("data", (chunk: Buffer) => {
      if (this.exited) return;
      this.lineBuf += this.decoder.write(chunk);
      let idx = this.lineBuf.indexOf("\n");
      while (idx >= 0) {
        const line = this.lineBuf.slice(0, idx);
        this.lineBuf = this.lineBuf.slice(idx + 1);
        this.handleLine(line);
        idx = this.lineBuf.indexOf("\n");
      }
      if (this.lineBuf.length > MAX_ACP_LINE) {
        this.lineBuf = "";
        this.onLog?.("[acp] line too large; closing connection\n");
        this.close();
      }
    });
    this.proc.stderr.on("data", (chunk) => {
      this.onLog?.(String(chunk));
    });
    this.proc.on("error", (err) => {
      this.exited = true;
      this.failAll(new Error("fx acp failed to start: " + String((err as Error).message || err)));
    });
    this.proc.on("exit", (code, signal) => {
      this.exited = true;
      this.failAll(new Error("fx acp exited (code " + code + ")"));
      this.onExit?.(code, signal);
    });
  }

  private dropPending(id: number): Pending | undefined {
    const p = this.pending.get(id);
    if (!p) return undefined;
    this.pending.delete(id);
    p.cleanup?.();
    return p;
  }

  private failAll(err: Error): void {
    for (const id of [...this.pending.keys()]) {
      const p = this.dropPending(id);
      p?.reject(err);
    }
  }

  private write(obj: unknown): boolean {
    if (this.closing || this.exited) return false;
    try {
      this.proc.stdin.write(JSON.stringify(obj) + "\n");
      return true;
    } catch {
      return false;
    }
  }

  request(method: string, params?: unknown, timeoutMs = 0, signal?: AbortSignal): Promise<any> {
    if (this.exited || this.closing) return Promise.reject(new Error("fx acp connection is closed"));
    if (signal?.aborted) return Promise.reject(Object.assign(new Error(method + " cancelled"), { code: -32800 }));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const onAbort = () => {
        const p = this.dropPending(id);
        if (p) p.reject(Object.assign(new Error(method + " cancelled"), { code: -32800 }));
      };
      const entry: Pending = { resolve, reject };
      entry.cleanup = () => {
        if (timer) clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      };
      this.pending.set(id, entry);
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          const p = this.dropPending(id);
          if (p) p.reject(new Error(method + " timed out after " + timeoutMs + "ms"));
        }, timeoutMs);
        timer.unref?.();
      }
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
      if (!this.write({ jsonrpc: "2.0", id, method, params: params ?? {} })) {
        const p = this.dropPending(id);
        p?.reject(new Error("fx acp stdin is closed"));
      }
    });
  }

  notify(method: string, params?: unknown): void {
    this.write({ jsonrpc: "2.0", method, params: params ?? {} });
  }

  respond(id: number, result: unknown): void {
    this.write({ jsonrpc: "2.0", id, result });
  }

  respondError(id: number, code: number, message: string): void {
    this.write({ jsonrpc: "2.0", id, error: { code, message } });
  }

  private handleLine(line: string): void {
    const text = line.trim();
    if (!text) return;
    let msg: any;
    try {
      msg = JSON.parse(text);
    } catch {
      this.onLog?.("[acp non-json] " + text.slice(0, 200) + "\n");
      return;
    }
    if (msg && typeof msg.id !== "undefined" && typeof msg.method === "string") {
      try {
        this.onRequest?.(msg.method, msg.params ?? {}, msg.id);
      } catch (err) {
        this.respondError(msg.id, -32603, "client handler failed: " + String((err as Error).message || err));
      }
      return;
    }
    if (msg && typeof msg.id !== "undefined" && ("result" in msg || "error" in msg)) {
      const p = this.dropPending(msg.id);
      if (!p) return;
      if (msg.error) {
        const err = new Error(String(msg.error.message || "JSON-RPC error"));
        (err as any).code = msg.error.code;
        p.reject(err);
      } else p.resolve(msg.result);
      return;
    }
    if (msg && typeof msg.method === "string") {
      try {
        this.onNotification?.(msg.method, msg.params ?? {});
      } catch (err) {
        this.onLog?.("[acp notification handler error] " + String((err as Error).message || err) + "\n");
      }
    }
  }

  /** Graceful stop, then hard kill after a short grace period. */
  close(): void {
    this.closing = true;
    try {
      this.proc.stdin.end();
    } catch {
      // ignore
    }
    try {
      this.proc.kill("SIGTERM");
    } catch {
      // ignore
    }
    const timer = setTimeout(() => {
      if (!this.exited) {
        try {
          this.proc.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
    }, 1500);
    timer.unref?.();
  }
}
