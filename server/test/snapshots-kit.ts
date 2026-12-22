// Helpers for the snapshot tests: real folders, real git.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { Snapshots } from "../src/snapshots.ts";

export function scratch(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "snapshots-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function setup(t: TestContext): { dir: string; data: string; snaps: Snapshots } {
  const data = scratch(t);
  return { dir: scratch(t), data, snaps: new Snapshots(data) };
}

export function put(dir: string, name: string, content: string | Buffer): void {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

export const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, name), "utf8");

export function run(dir: string, ...args: string[]): void {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, env, stdio: "pipe" });
}

export function repo(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  run(dir, "init", "-q");
}

export const walk = (dir: string) => (fs.readdirSync(dir, { recursive: true }) as string[]).sort().map((name) => path.join(dir, name));

/** Every object in every shadow repository under a data folder: what was actually stored. */
export function stored(data: string): string {
  return fs.readdirSync(path.join(data, "shadow")).map((name) => {
    const env = { ...process.env, GIT_DIR: path.join(data, "shadow", name), GIT_CONFIG_GLOBAL: "/dev/null" };
    return execFileSync("git", ["cat-file", "--batch-all-objects", "--batch"], { env, encoding: "latin1" });
  }).join("");
}

/** Back-date everything, so that a program merely touching a file shows. */
export function age(dir: string): void {
  const old = new Date("2020-01-01");
  for (const file of walk(dir)) fs.utimesSync(file, old, old);
}

export function fingerprint(dir: string): string[] {
  return walk(dir).map((file) => {
    const stat = fs.lstatSync(file);
    const hash = stat.isFile() ? crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") : "";
    return [path.relative(dir, file), stat.mode, stat.mtimeMs, hash].join(" ");
  });
}
