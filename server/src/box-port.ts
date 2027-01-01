// Lets the browser reach a server the agent started inside a box: one port, when it is asked for.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { connect, createServer } from "node:net";
import { which } from "./box.ts";

type Door = { control: string; host: string; inside: number; outside: number; opened: number };
const KEEP_MS = 8 * 3600_000;
/** The ports opened so far, by the port on this computer. */
const doors = new Map<number, Door>();
/** A server may listen on only one of the two. */
const HOSTS = ["127.0.0.1", "::1"];
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// pasta accepts first and drops the connection when nothing listens inside, so "connected" is not enough.
function answers(host: string, port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect(port, host);
    let connected = false;
    const end = (result: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      done(result);
    };
    const timer = setTimeout(() => end(connected), 200);
    socket.on("connect", () => (connected = true));
    socket.on("error", () => end(false));
    socket.on("close", () => end(false));
    socket.resume();
  });
}

const freePort = () =>
  new Promise<number>((done, fail) => {
    const server = createServer().once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });

const change = (pesto: string, how: "--add" | "--delete", { control, host, inside, outside }: Door) =>
  new Promise<boolean>((done) => execFile(pesto, [how, "-t", `${host}/${outside}:${inside}`, control], { timeout: 3000 }, (error) => done(!error)));

let last: Promise<unknown> = Promise.resolve();

/** The port on this computer where the server at `port` in one of the boxes answers; null when nothing answers.
 *  One at a time, so that a second click finds what the first one opened. */
export function openPort(control: string | string[], port: number): Promise<number | null> {
  const mine = last.then(() => open([control].flat(), port));
  last = mine.catch(() => {});
  return mine;
}

/** The box has ended, and its ports with it: whatever answers there later is something else. */
export function forgetPorts(control: string): void {
  for (const door of doors.values()) if (door.control === control) doors.delete(door.outside);
}

async function open(controls: string[], port: number): Promise<number | null> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const pesto = which("pesto");
  if (!pesto) throw Object.assign(new Error("A server inside the box can only be opened with a newer passt, one that comes with pesto."), { status: 409 });
  for (const door of doors.values()) {
    if (!controls.includes(door.control) || door.inside !== port) continue;
    if (await answers(door.host, door.outside)) {
      door.opened = Date.now();
      return door.outside;
    }
    doors.delete(door.outside);
    await change(pesto, "--delete", door);
  }
  const taken = (await Promise.all(HOSTS.map((host) => answers(host, port)))).includes(true);
  for (const control of controls) {
    if (!existsSync(control)) continue;
    const outside = taken ? await freePort() : port;
    for (const host of HOSTS) {
      const door = { control, host, inside: port, outside, opened: Date.now() };
      if (!(await change(pesto, "--add", door))) continue;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (await answers(host, outside)) {
          doors.set(outside, door);
          return outside;
        }
        await sleep(100);
      }
      await change(pesto, "--delete", door);
    }
  }
  // Not in the box: perhaps it was started outside, with his yes. A port opened for another run is not that.
  return taken && !doors.has(port) ? port : null;
}

/** Whether a server he opened in this box still runs. A forgotten one does not hold the box for ever. */
export async function serving(control: string, keepMs = KEEP_MS): Promise<boolean> {
  const own = [...doors.values()].filter((door) => door.control === control && Date.now() - door.opened < keepMs);
  return (await Promise.all(own.map((door) => answers(door.host, door.outside)))).includes(true);
}
