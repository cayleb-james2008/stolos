// The box every agent command runs in: a private network (pasta) around a sealed
// filesystem (bubblewrap). What is visible inside lives in box-view.ts.
import { execFile, spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { gitMounts, inside } from "./box-git.ts";
import { canScratch, Scratch } from "./box-scratch.ts";
import { viewArgs } from "./box-view.ts";

export { guardGit } from "./box-git.ts";
export { scanLimits, stillLooking } from "./box-home.ts";
export { forgetProject, prepareBox } from "./box-view.ts";

export type BoxSpec = {
  project: string;
  reads?: string[]; // his other folders the box should see besides the usual ones; pass to prepareBox too
  projectMode?: "write" | "throwaway";
  tmp: string;
  engine?: boolean;
  scratch?: boolean; // for checks: writes outside the project succeed and are thrown away
  hostPort?: number | { inside: number; outside: number } | null;
  control?: string | null;
  env?: Record<string, string>;
  extraReadOnly?: { from: string; to: string }[];
  offline?: true; // no network but the box's own loopback and the forwarded port
  hide?: string[]; // folders of his that must look empty
  ownSessions?: true; // fx's saved sessions are empty here and gone with the box
  low?: true; // runs at low priority, all of it
};

// "--config-net" comes first: without it the box has a loopback and nothing else.
const PASTA = ["--config-net", "--no-map-gw", "--host-lo-to-ns-lo", "-t", "none", "-u", "none"];
const ENV = "/usr/bin/env";

function which(name: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const path = resolve(dir, name);
    try {
      accessSync(path, constants.X_OK);
      return path;
    } catch {}
  }
  return null;
}

let status: { key: string; value: { ready: boolean; missing: string[] } } | null = null;

export function boxStatus(): { ready: boolean; missing: string[] } {
  const key = process.env.PATH ?? "";
  if (status?.key === key) return status.value;
  const missing: string[] = [];
  const bwrap = which("bwrap");
  const pasta = which("pasta");
  if (!bwrap) missing.push("bubblewrap (bwrap) is not installed");
  if (!pasta) missing.push("passt (pasta) is not installed");
  if (!which("setpriv")) missing.push("util-linux (setpriv) is not installed");
  const probe = (command: string, args: string[]) => spawnSync(command, args, { timeout: 5000, encoding: "utf8" });
  if (bwrap && probe(bwrap, ["--unshare-user", "--ro-bind", "/", "/", "true"]).status !== 0) {
    missing.push("this system does not let a normal user create user namespaces");
  }
  if (pasta && probe(pasta, ["--config-net", "-q", "-t", "none", "-u", "none", "-T", "none", "-U", "none", "--", "true"]).status !== 0) {
    missing.push("pasta cannot create a private network here");
  }
  status = { key, value: { ready: missing.length === 0, missing } };
  return status.value;
}

let scratch = "";

// Written outside anything the box can write, so it cannot be turned into a link to a real file.
function ownFile(name: string, content: string): string {
  if (!scratch || !existsSync(scratch)) {
    scratch = mkdtempSync(join(tmpdir(), "stolos-box-"));
    const made = scratch;
    process.once("exit", () => rmSync(made, { recursive: true, force: true }));
  }
  const path = join(scratch, name);
  if (!existsSync(path) || readFileSync(path, "utf8") !== content) writeFileSync(path, content, { mode: 0o644 });
  return path;
}

// fx in the box must not renew his ChatGPT sign-in: it could not save the new token, and the old one would be
// spent. So the sign-in service leads nowhere in there; the app renews it outside.
function hostsFile(): string {
  let hosts = "";
  try {
    hosts = readFileSync("/etc/hosts", "utf8");
  } catch {}
  return ownFile("hosts", `127.0.0.1 auth.openai.com\n::1 auth.openai.com\n${hosts}`);
}

// Where a box mounts its scratch tmpfs, in its own mount space: the host's folder is never touched. It must not
// be inside anything the box shows, or the overlay is refused.
function scratchLayer(spec: BoxSpec): Scratch | null {
  if (!spec.scratch || spec.engine) return null;
  const used = [spec.project, spec.tmp, spec.control, tmpdir(), homedir()];
  const dir = ["/srv", "/mnt", "/media"].find((at) => existsSync(at) && !used.some((path) => path && inside(path, at)));
  return dir && canScratch(dir) ? new Scratch(dir) : null;
}

function network(spec: BoxSpec): { pasta: string[]; mounts: string[] } {
  const port = spec.hostPort;
  const forward = port == null ? "none" : typeof port === "number" ? String(port) : `${port.inside}:${port.outside}`;
  const pasta = [...(spec.offline ? PASTA.slice(1) : PASTA), "-T", forward, "-U", "none", "-q"];
  const mounts: string[] = [];
  let conf = "";
  try {
    conf = readFileSync("/etc/resolv.conf", "utf8");
  } catch {}
  const server = spec.offline ? undefined : /^\s*nameserver\s+(\S+)/m.exec(conf)?.[1];
  if (server) {
    pasta.push("--dns-host", server, "--dns-forward", "169.254.1.1");
    mounts.push("--ro-bind", ownFile("resolv.conf", "nameserver 169.254.1.1\n"), realpathSync("/etc/resolv.conf"));
  }
  if (spec.engine) mounts.push("--ro-bind", hostsFile(), realpathSync("/etc/hosts"));
  if (spec.control) pasta.push("-c", spec.control);
  return { pasta, mounts };
}

function cleanEnv(extra: Record<string, string> = {}): string[] {
  const host = process.env;
  const env: Record<string, string> = {
    HOME: homedir(),
    USER: host.USER ?? "user",
    LOGNAME: host.LOGNAME ?? host.USER ?? "user",
    LANG: host.LANG ?? "C.UTF-8",
    SHELL: host.SHELL ?? "/bin/bash",
    PATH: host.PATH ?? "/usr/bin",
    TERM: "dumb",
    XDG_RUNTIME_DIR: "/run",
    ...extra,
  };
  return Object.entries(env).map(([name, value]) => `${name}=${value}`);
}

/** `isStale()` turns true once the project has something to hide that this box does not cover: open a new one. */
export function boxCommand(spec: BoxSpec, argv: string[]): { command: string; args: string[]; isStale: () => boolean } {
  const ready = boxStatus();
  if (!ready.ready) throw new Error(`The box cannot start: ${ready.missing.join("; ")}`);
  const net = network(spec);
  const layer = scratchLayer(spec);
  const git = gitMounts(spec.project, spec.projectMode ?? "write", Boolean(layer));
  const view = viewArgs(spec, net.mounts, git, layer);
  // env -i: bwrap stays as process 1 inside, and its environment is readable from there.
  // setpriv: pasta does not otherwise die when the app does.
  return {
    command: which("setpriv")!,
    args: [
      "--pdeathsig", "KILL", "--", ...(spec.low ? [which("nice")!, "-n", "10"] : []), which("pasta")!, ...net.pasta, "--",
      ...(layer?.prefix() ?? []),
      ENV, "-i", ...cleanEnv(spec.env), which("bwrap")!,
      "--unshare-user", "--uid", String(process.getuid!()), "--gid", String(process.getgid!()),
      "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--hostname", "stolos",
      "--die-with-parent", "--new-session",
      ...view.args,
      "--chdir", spec.project, "--", ...argv,
    ],
    isStale: view.isStale,
  };
}

const opened = new Set<string>();
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// pasta accepts first and drops the connection when nothing listens inside, so "connected" is not enough.
function probe(port: number): Promise<"refused" | "dropped" | "open"> {
  return new Promise((done) => {
    const socket = connect(port, "127.0.0.1");
    let connected = false;
    const end = (result: "refused" | "dropped" | "open") => {
      clearTimeout(timer);
      socket.destroy();
      done(result);
    };
    const timer = setTimeout(() => end(connected ? "open" : "refused"), 200);
    socket.on("connect", () => (connected = true));
    socket.on("error", () => end(connected ? "dropped" : "refused"));
    socket.on("close", () => end(connected ? "dropped" : "refused"));
    socket.resume();
  });
}

export async function openPort(control: string, port: number): Promise<boolean> {
  const pesto = which("pesto");
  if (!pesto || !Number.isInteger(port) || port < 1 || port > 65535) return false;
  let key: string;
  try {
    const socket = statSync(control);
    key = `${control} ${socket.ino} ${socket.ctimeMs} ${port}`;
  } catch {
    return false;
  }
  if (!opened.has(key)) {
    // Something of the host's already answers there: it is not the server in the box.
    if ((await probe(port)) !== "refused") return false;
    const added = await new Promise<boolean>((done) =>
      execFile(pesto, ["--add", "-t", `127.0.0.1/${port}`, control], { timeout: 3000 }, (error) => done(!error)),
    );
    if (!added) return false;
    opened.add(key);
  }
  for (let attempt = 0; attempt < 10; attempt++) {
    if ((await probe(port)) === "open") return true;
    await sleep(100);
  }
  return false;
}
