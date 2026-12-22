// Shared by the box tests. Importing it gives the test file a fake home under TMPDIR.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before } from "node:test";
import { boxCommand, boxStatus, prepareBox, type BoxSpec } from "../src/box.ts";

const status = boxStatus();
export const skip = status.ready ? false : status.missing.join("; ");
const realHome = process.env.HOME;
export const node = { from: dirname(dirname(process.execPath)), to: dirname(dirname(process.execPath)) };
export let base = "";
export let home = "";

export const put = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
export const git = (dir: string, ...args: string[]): string =>
  execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    encoding: "utf8",
  });

before(() => {
  base = realpathSync(mkdtempSync(join(process.env.TMPDIR || tmpdir(), "box-")));
  home = join(base, "home");
  put(join(home, ".unlisted/blob"), "UNLISTED");
  put(join(home, ".config/sometool/notes"), "UNLISTED");
  put(join(home, "Work/other/readme"), "other");
  put(join(home, ".agents/AGENTS.md"), "rules");
  put(join(home, ".fx/settings.json"), "host-settings");
  process.env.HOME = home;
});
after(() => {
  process.env.HOME = realHome;
  if (base) rmSync(base, { recursive: true, force: true });
});

/** A project folder (under the fake home's Work unless `at` is given) and its private tmp, ready for boxCommand. */
export async function make(name: string, at: string = join(home, "Work"), reads?: string[]): Promise<{ project: string; tmp: string; reads?: string[] }> {
  const project = join(at, name);
  const tmp = join(base, `${name}-tmp`);
  mkdirSync(project, { recursive: true });
  mkdirSync(tmp, { recursive: true });
  await prepareBox(project, reads);
  return { project, tmp, reads };
}

export type Ran = { code: number | null; out: string };
/** Runs a bash script in a box; `out` is stdout and stderr together. */
export function run(spec: BoxSpec, script: string, input = ""): Promise<Ran> {
  const { command, args } = boxCommand(spec, ["bash", "-c", script]);
  const child = spawn(command, args, { stdio: "pipe" });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (out += chunk));
  child.stdin.end(input);
  const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
  return new Promise((done) =>
    child.on("close", (code) => {
      clearTimeout(timer);
      done({ code, out });
    }),
  );
}

export async function readOnly(spec: BoxSpec, script: string): Promise<void> {
  const ran = await run(spec, script);
  assert.notEqual(ran.code, 0, script);
  assert.match(ran.out, /Read-only file system|Device or resource busy|Permission denied/, script);
}

export async function serve(t: { after(fn: () => void): void }, body: string): Promise<number> {
  const server = createServer((_q, r) => r.end(body));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  return (server.address() as AddressInfo).port;
}

export async function until(check: () => boolean | Promise<boolean>): Promise<boolean> {
  for (let i = 0; i < 100 && !(await check()); i++) await new Promise((done) => setTimeout(done, 30));
  return await check();
}
