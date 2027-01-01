// The shells of his terminals. In a project it is boxed like the work there; a chat in his home folder has a plain one, as
// every terminal on his desktop is: no box can hold all he has. One lives with its run: it goes on while he looks elsewhere, and ends on Stop, with the
// run, with Stolos, or to make room for a newer one. Being quiet ends nothing: a dev server often prints nothing.
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { boxCommand, prepareBox } from "../box.ts";
import { inside } from "../box-git.ts";
import { forgetPorts } from "../box-port.ts";
import { ensurePrivateDir, signalGroup } from "../util.ts";
import { BEGIN, heard, interrupt, queue, wrapped, type Job, type Queue } from "./shell-jobs.ts";

/** `n` counts what a shell has printed, so that a screen that looks again takes only what it has not seen. */
export type Chunk = { stream: "stdout" | "stderr"; data: string; n: number };
/** `room`: it was stopped to make room for a newer one. */
export type Looker = { output(chunk: Chunk): void; exit(said: { code: number | null; signal: string | null; stopped?: true; room?: true }): void; jobs?(jobs: Job[]): void };

const MOST_ALIVE = 8;
const KEPT_CHUNKS = 200;
const KEPT_BYTES = 64 * 1024;
const BASH = ["/bin/bash", "--noprofile", "--norc"];

/** A folder that holds his home gets no box. */
export const isOpen = (cwd: string): boolean => inside(os.homedir(), cwd);
/** With the programs his own terminal finds: they come from his login shell. Nothing of Stolos's own goes along. */
function openShell(cwd: string) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(FLEET_IDE|STOLOS)_/.test(name)));
  return { command: process.env.SHELL || "/bin/sh", args: ["-lc", "exec " + BASH.join(" ")], options: { cwd, env: { ...env, TERM: "xterm-256color" } } };
}

type Shell = {
  proc: ChildProcess; pid: number; cwd: string; control: string;
  lookers: Set<Looker>; buffer: Chunk[]; bytes: number; printed: number;
  /** When something was last typed or printed, or somebody last looked. */
  used: number;
  /** His commands: the first one runs, the others wait. */
  queue: Queue;
};

export class Shells {
  private dir: string;
  private live = new Map<string, Shell>();
  private opening = new Map<string, Promise<Shell>>();
  /** Runs whose shell made room while nobody looked: they are told when they look again. */
  private dropped = new Set<string>();
  private closed = false;

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, "c");
    process.once("exit", this.dispose);
  }

  /** The run's shell: the one it has, or a new one in `cwd`. */
  open(id: string, cwd: string): Promise<{ pid: number; cwd: string }> {
    const has = this.live.get(id);
    if (has?.cwd === cwd) return Promise.resolve(has);
    const coming = this.opening.get(id);
    if (coming) return coming;
    // Its folder is another one now.
    if (has) this.stop(id);
    const mine: Promise<Shell> = this.start(id, cwd, () => this.opening.get(id) === mine).finally(() => {
      if (this.opening.get(id) === mine) this.opening.delete(id);
    });
    this.opening.set(id, mine);
    return mine;
  }

  private async start(id: string, cwd: string, wanted: () => boolean): Promise<Shell> {
    await (isOpen(cwd) ? null : prepareBox(cwd));
    if (this.closed || !wanted()) throw Object.assign(new Error("Terminal was stopped"), { status: 409 });
    this.makeRoom();
    ensurePrivateDir(this.dir);
    // Its own way to open a port, so that Preview reaches a server started here. The box never sees it.
    const control = path.join(this.dir, id.slice(-12) + ".term");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-term-"));
    const clean = () => fs.rmSync(tmp, { recursive: true, force: true });
    let proc: ChildProcess;
    try {
      const cmd = isOpen(cwd) ? openShell(cwd) : { ...boxCommand({ project: cwd, tmp, control, env: { TERM: "xterm-256color" } }, BASH), options: {} };
      fs.rmSync(control, { force: true });
      proc = spawn(cmd.command, cmd.args, { ...cmd.options, stdio: ["pipe", "pipe", "pipe"], detached: true }); // for signalGroup
      if (!proc.pid) throw new Error("The terminal could not start");
    } catch (err) {
      clean();
      throw err;
    }
    const shell: Shell = { proc, pid: proc.pid, cwd, control, lookers: new Set(), buffer: [], bytes: 0, printed: 0, used: Date.now(), queue: queue() };
    this.live.set(id, shell);
    for (const stream of ["stdout", "stderr"] as const) {
      proc[stream]!.setEncoding("utf8").on("data", (data: string) => this.printed(shell, stream, data));
    }
    proc.stdin!.on("error", () => {});
    proc.stdin!.write(BEGIN);
    let over = false;
    const ended = (code: number | null, signal: NodeJS.Signals | null) => {
      if (over) return;
      over = true;
      signalGroup(proc.pid, "SIGKILL"); // whatever of its group is left
      clean();
      // It ended by itself: nobody has said so yet.
      if (this.live.get(id) === shell) this.end(id, shell, { code, signal });
    };
    proc.on("exit", ended);
    proc.on("error", () => ended(1, null));
    return shell;
  }

  private printed(shell: Shell, stream: Chunk["stream"], data: string): void {
    const { text, done } = stream === "stdout" ? heard(shell.queue, data) : { text: data, done: [] };
    if (text) this.said(shell, { stream, data: text, n: ++shell.printed });
    if (done.length) this.drop(shell, done[0]!);
  }

  private tell(shell: Shell): void {
    for (const looker of shell.lookers) looker.jobs?.([...shell.queue.jobs]);
  }

  /** The first one that waits goes to the shell. */
  private next(shell: Shell): void {
    const job = shell.queue.jobs[0];
    if (!job || job.startedAt) return;
    shell.queue.jobs[0] = { ...job, startedAt: Date.now() };
    shell.proc.stdin!.write(wrapped(job));
  }

  private drop(shell: Shell, n: number): void {
    shell.queue.jobs = shell.queue.jobs.filter((job) => job.n !== n);
    this.next(shell);
    this.tell(shell);
  }

  /** A command of his, named `n` by whoever sent it. */
  run(id: string, command: string, n: number): boolean {
    const shell = this.live.get(id);
    if (!shell?.proc.stdin?.writable) return false;
    shell.used = Date.now();
    shell.queue.jobs.push({ n, command });
    this.next(shell);
    this.tell(shell);
    return true;
  }

  /** Ctrl+C for the command that runs; one that still waits is forgotten. */
  interrupt(id: string, n: number): boolean {
    const shell = this.live.get(id);
    const at = shell?.queue.jobs.findIndex((job) => job.n === n) ?? -1;
    if (!shell || at < 0) return false;
    if (at > 0) this.drop(shell, n);
    else interrupt(shell.pid, shell.queue.behind);
    return true;
  }

  /** A line that waits is what the running program asked for: it goes to that program's input. */
  give(id: string, n: number): boolean {
    const shell = this.live.get(id);
    const job = shell?.queue.jobs.slice(1).find((j) => j.n === n);
    if (!shell || !job || !this.write(id, job.command + "\n")) return false;
    this.drop(shell, n);
    return true;
  }

  private said(shell: Shell, chunk: Chunk): void {
    shell.used = Date.now();
    shell.buffer.push(chunk);
    shell.bytes += Buffer.byteLength(chunk.data);
    while (shell.buffer.length > KEPT_CHUNKS || shell.bytes > KEPT_BYTES) shell.bytes -= Buffer.byteLength(shell.buffer.shift()!.data);
    for (const looker of shell.lookers) looker.output(chunk);
  }

  /** Look at a run's shell: all it has kept, then what comes. Returns how to look away; null when there is none. */
  attach(id: string, looker: Looker): (() => void) | null {
    const shell = this.live.get(id);
    if (!shell) return null;
    shell.lookers.add(looker);
    for (const chunk of shell.buffer) looker.output(chunk);
    looker.jobs?.([...shell.queue.jobs]);
    return () => {
      if (shell.lookers.delete(looker)) shell.used = Date.now();
    };
  }

  write(id: string, data: string): boolean {
    const shell = this.live.get(id);
    if (!shell?.proc.stdin?.writable) return false;
    shell.used = Date.now();
    shell.proc.stdin.write(data);
    return true;
  }

  /** Where to ask for a port of this run's shell, while it has one. */
  control(id: string): string | null {
    return this.live.get(id)?.control ?? null;
  }

  /** Whether this run's shell was stopped to make room and it has not been told yet. */
  madeRoom(id: string): boolean {
    return this.dropped.delete(id);
  }

  stop(id: string, room?: true): boolean {
    this.dropped.delete(id);
    const coming = this.opening.delete(id);
    const shell = this.live.get(id);
    if (!shell) return coming;
    // At once: a softer signal would reach pasta alone, never what runs in the box.
    signalGroup(shell.pid, "SIGKILL");
    if (room && !shell.lookers.size) this.dropped.add(id);
    this.end(id, shell, { code: null, signal: "SIGTERM", stopped: true, room });
    return true;
  }

  private end(id: string, shell: Shell, said: Parameters<Looker["exit"]>[0]): void {
    this.live.delete(id);
    forgetPorts(shell.control);
    fs.rmSync(shell.control, { force: true });
    for (const looker of shell.lookers) looker.exit(said);
    shell.lookers.clear();
  }

  /** The one longest idle goes first, and one somebody looks at only when all are looked at. */
  private makeRoom(): void {
    const order = [...this.live].sort(([, a], [, b]) => Number(a.lookers.size > 0) - Number(b.lookers.size > 0) || a.used - b.used);
    for (const [id] of order.slice(0, Math.max(0, this.live.size - MOST_ALIVE + 1))) this.stop(id, true);
  }

  dispose = (): void => {
    this.closed = true;
    process.off("exit", this.dispose);
    this.opening.clear();
    for (const id of [...this.live.keys()]) this.stop(id);
  };
}