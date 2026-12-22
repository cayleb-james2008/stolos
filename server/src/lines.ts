// A program that speaks one JSON message per line, both ways, and answers what it is asked by id.
// fx and Claude Code are both such programs; what the messages mean is known to rpc.ts and claude/wire.ts.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

const MAX_LINE = 16 * 1024 * 1024;
const CLOSE_KILL_GRACE_MS = 1500;

export type Program = { command: string; args: string[]; cwd: string; env?: NodeJS.ProcessEnv };
type Wait = { resolve: (value: any) => void; reject: (err: Error) => void; timer?: NodeJS.Timeout };

export class LineProcess {
  private name: string;
  readonly proc: ChildProcessWithoutNullStreams;
  private waits = new Map<string | number, Wait>();
  private buf = "";
  private decoder = new StringDecoder("utf8");
  private closing: Promise<void> | null = null;
  exited = false;
  onMessage: (msg: any) => void = () => {};
  onExit: () => void = () => {};
  onLog: (text: string) => void = () => {};

  /** `name` is what it is called when it fails. */
  constructor(name: string, program: Program) {
    this.name = name;
    this.proc = spawn(program.command, program.args, {
      cwd: program.cwd,
      env: program.env || process.env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: true, // its own process group: Ubuntu does not let pasta end what it started, the app can
    });
    this.proc.stdout.on("data", (chunk: Buffer) => this.read(chunk));
    // It may end before it has read everything. Its exit tells the rest.
    this.proc.stdin.on("error", () => {});
    this.proc.stderr.on("data", (chunk) => this.onLog(String(chunk)));
    this.proc.on("error", (err) => {
      this.exited = true;
      this.failAll(name + " failed to start: " + String((err as Error).message || err));
    });
    this.proc.on("exit", (code) => {
      this.exited = true;
      this.signal("SIGKILL"); // whatever of its group is left
      this.failAll(name + " exited (code " + code + ")");
      this.onExit();
    });
  }

  private read(chunk: Buffer): void {
    if (this.exited) return;
    this.buf += this.decoder.write(chunk);
    for (let at = this.buf.indexOf("\n"); at >= 0; at = this.buf.indexOf("\n")) {
      const line = this.buf.slice(0, at).trim();
      this.buf = this.buf.slice(at + 1);
      if (line) this.take(line);
    }
    if (this.buf.length > MAX_LINE) {
      this.buf = "";
      this.onLog("[" + this.name + "] line too large; closing connection\n");
      void this.close();
    }
  }

  private take(line: string): void {
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      return this.onLog("[" + this.name + " non-json] " + line.slice(0, 200) + "\n");
    }
    if (!msg || typeof msg !== "object") return;
    try {
      this.onMessage(msg);
    } catch (err) {
      this.onLog("[" + this.name + " handler error] " + String((err as Error).message || err) + "\n");
    }
  }

  send(msg: unknown): boolean {
    if (this.closing || this.exited) return false;
    try {
      this.proc.stdin.write(JSON.stringify(msg) + "\n");
      return true;
    } catch {
      return false;
    }
  }

  /** Sends a message whose answer comes back through `settle` with the same id. */
  ask(id: string | number, msg: unknown, what: string, timeoutMs = 0): Promise<any> {
    return new Promise((resolve, reject) => {
      const wait: Wait = { resolve, reject };
      this.waits.set(id, wait);
      if (timeoutMs > 0) {
        wait.timer = setTimeout(() => this.settle(id, new Error(what + " timed out after " + timeoutMs + "ms")), timeoutMs);
        wait.timer.unref();
      }
      if (!this.send(msg)) this.settle(id, new Error(this.name + " connection is closed"));
    });
  }

  settle(id: string | number, error: Error | null, value?: unknown): void {
    const wait = this.waits.get(id);
    if (!wait) return;
    this.waits.delete(id);
    clearTimeout(wait.timer);
    if (error) wait.reject(error);
    else wait.resolve(value);
  }

  private failAll(why: string): void {
    for (const id of [...this.waits.keys()]) this.settle(id, new Error(why));
  }

  /** Graceful stop, then a hard kill after a short grace period. Resolves when it has exited. */
  close(): Promise<void> {
    if (this.exited) return Promise.resolve();
    this.closing ??= new Promise<void>((resolve) => {
      try {
        this.proc.stdin.end();
      } catch {
        // already closed
      }
      // The kill timer stays referenced while a caller waits for the exit (daemon shutdown).
      const timer = setTimeout(() => this.signal("SIGKILL"), CLOSE_KILL_GRACE_MS);
      const finish = () => {
        clearTimeout(timer);
        resolve();
      };
      this.proc.once("exit", finish);
      this.proc.once("error", finish);
      this.signal("SIGTERM");
    });
    return this.closing;
  }

  private signal(name: "SIGTERM" | "SIGKILL"): void {
    try {
      if (this.proc.pid) process.kill(-this.proc.pid, name);
    } catch {
      // already gone
    }
  }
}