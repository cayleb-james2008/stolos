// The box every agent command runs in: a private network (pasta) around a sealed
// filesystem (bubblewrap). What is visible inside lives in box-view.ts.
import { execFile, spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import type { AcpBoxSpec } from "./box-acp.ts";
import type { ClaudeFolders } from "./box-claude.ts";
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
  engine?: boolean; // fx is in it
  claude?: ClaudeFolders; // his own Claude Code is in it
  acp?: AcpBoxSpec; // external ACP engine overlay mounts (Lane 1)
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

export function which(name: string): string | null {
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
  const tried = pasta && probe(pasta, [...network({ project: "/", tmp: "/" }).pasta, "--", "true"]);
  if (tried && tried.status !== 0) {
    missing.push(/unrecognized option|invalid option|usage:/i.test(tried.stderr + tried.stdout) ? "passt (pasta) is too old" : "pasta cannot create a private network here");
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

/** All a command in the box finds in its environment. */
export function boxEnv(): Record<string, string> {
  const host = process.env;
  return {
    HOME: homedir(),
    USER: host.USER ?? "user",
    LOGNAME: host.LOGNAME ?? host.USER ?? "user",
    LANG: host.LANG ?? "C.UTF-8",
    SHELL: host.SHELL ?? "/bin/bash",
    PATH: host.PATH ?? "/usr/bin",
    TERM: "dumb",
    XDG_RUNTIME_DIR: "/run",
  };
}

/** `isStale()` turns true once the project has something to hide that this box does not cover: open a new one. */
export function boxCommand(given: BoxSpec, argv: string[]): { command: string; args: string[]; isStale: () => boolean } {
  const ready = boxStatus();
  if (!ready.ready) throw new Error(`The box cannot start: ${ready.missing.join("; ")}`);
  // An older pasta has no control socket; it comes together with pesto, which talks to it.
  const spec = which("pesto") ? given : { ...given, control: null };
  const net = network(spec);
  const layer = scratchLayer(spec);
  const git = gitMounts(spec.project, spec.projectMode ?? "write", Boolean(layer));
  const view = viewArgs(spec, net.mounts, git, layer);
  // env -i: bwrap stays as process 1 inside, and its environment is readable from there. It comes before pasta,
  // because Ubuntu lets pasta start programs from /usr/bin only, and its env is a link to another folder.
  // setpriv: pasta does not otherwise die when the app does.
  return {
    command: which("setpriv")!,
    args: [
      "--pdeathsig", "KILL", "--", ...(spec.low ? [which("nice")!, "-n", "10"] : []),
      ENV, "-i", ...Object.entries({ ...boxEnv(), ...spec.env }).map(([name, value]) => `${name}=${value}`), which("pasta")!, ...net.pasta, "--",
      ...(layer?.prefix() ?? []), which("bwrap")!,
      "--unshare-user", "--uid", String(process.getuid!()), "--gid", String(process.getgid!()),
      "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--hostname", "stolos",
      "--die-with-parent", "--new-session",
      ...view.args,
      "--chdir", spec.project, "--", ...argv,
    ],
    isStale: view.isStale,
  };
}
