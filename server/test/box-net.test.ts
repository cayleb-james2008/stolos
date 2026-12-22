import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { boxCommand, openPort } from "../src/box.ts";
import { home, make, node, run, serve, skip, until } from "./box-kit.ts";

const get = (port: number) => `curl -s -m 3 http://127.0.0.1:${port}/ || echo blocked-${port};echo`;

test("only the one given host port is reachable, also under another number", { skip }, async (t) => {
  const open = await serve(t, "OPEN");
  const closed = await serve(t, "PRIVATE");
  const spec = await make("ports");
  const none = await run(spec, `${get(open)}; ${get(closed)}`);
  assert.doesNotMatch(none.out, /OPEN|PRIVATE/);
  const one = await run({ ...spec, hostPort: open }, `${get(open)}; ${get(closed)}`);
  assert.match(one.out, /OPEN/);
  assert.doesNotMatch(one.out, /PRIVATE/);
  const mapped = await run({ ...spec, hostPort: { inside: 4199, outside: open } }, `${get(4199)}; ${get(open)}`);
  assert.match(mapped.out, /OPEN/);
  assert.match(mapped.out, new RegExp(`blocked-${open}`));
});

const online = spawnSync("curl", ["-s", "-m", "5", "-o", "/dev/null", "https://registry.npmjs.org/left-pad"]).status === 0;

test("names resolve and https works", { skip: skip || (online ? false : "offline") }, async () => {
  const spec = await make("net");
  const ran = await run(spec, "getent hosts registry.npmjs.org && curl -s -m 8 -o /dev/null -w 'http %{http_code}' https://registry.npmjs.org/left-pad");
  assert.equal(ran.code, 0, ran.out);
  assert.match(ran.out, /http 200/);
});

const marker = () => String(7000 + Math.floor(Math.random() * 1_000_000));
const living = (mark: string) =>
  readdirSync("/proc").filter((pid) => {
    try {
      return /^\d+$/.test(pid) && readFileSync(`/proc/${pid}/cmdline`, "utf8") === `sleep\0${mark}\0`;
    } catch {
      return false;
    }
  });
const stubborn = (mark: string) => `trap '' TERM HUP INT; setsid bash -c "trap '' TERM HUP INT; sleep ${mark}" & sleep ${mark}`;
const reap = (mark: string) => () => living(mark).forEach((pid) => process.kill(Number(pid), "SIGKILL"));
for (const signal of ["SIGTERM", "SIGKILL"] as const) {
  test(`${signal} to the box takes everything in it`, { skip }, async (t) => {
    const spec = await make(`kill-${signal}`);
    const mark = marker();
    t.after(reap(mark));
    const { command, args } = boxCommand(spec, ["bash", "-c", stubborn(mark)]);
    const child = spawn(command, args, { stdio: "ignore" });
    assert.ok(await until(() => living(mark).length === 2));
    child.kill(signal);
    assert.ok(await until(() => living(mark).length === 0), `left: ${living(mark)}`);
  });
}

test("the box dies when the app is killed", { skip }, async (t) => {
  const spec = await make("orphan");
  const mark = marker();
  t.after(reap(mark));
  const { command, args } = boxCommand(spec, ["bash", "-c", stubborn(mark)]);
  const app = spawn(process.execPath, [
    "-e",
    `require("node:child_process").spawn(${JSON.stringify(command)}, ${JSON.stringify(args)}, { stdio: "ignore" }); setInterval(() => {}, 1000);`,
  ]);
  t.after(() => app.kill("SIGKILL"));
  assert.ok(await until(() => living(mark).length === 2));
  app.kill("SIGKILL");
  assert.ok(await until(() => living(mark).length === 0), `left: ${living(mark)}`);
});

test("openPort reaches a dev server inside; the box cannot reach the control socket", { skip }, async (t) => {
  const spec = await make("dev");
  const control = join(home, "Work/c.sock");
  const taken = await serve(t, "HOST");
  const port = 20_000 + Math.floor(Math.random() * 10_000);
  const script = `require("node:http").createServer((q, r) => r.end("from the box")).listen(${port}, "127.0.0.1");
    const s = require("node:net").connect("${control}");
    s.on("connect", () => console.log("REACHED"));
    s.on("error", () => console.log("no control"));`;
  const { command, args } = boxCommand({ ...spec, control, extraReadOnly: [node] }, [process.execPath, "-e", script]);
  const child = spawn(command, args, { stdio: "pipe" });
  t.after(() => child.kill("SIGKILL"));
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  child.stderr.on("data", (chunk) => (out += chunk));
  assert.ok(await until(() => /no control|REACHED/.test(out)), out);
  assert.match(out, /no control/);
  await assert.rejects(fetch(`http://127.0.0.1:${port}/`));
  assert.equal(await openPort(control, taken), false, "a port the host already uses");
  assert.equal(await openPort(control, port), true);
  assert.equal(await openPort(control, port), true);
  assert.equal(await (await fetch(`http://127.0.0.1:${port}/`, { headers: { connection: "close" } })).text(), "from the box");
  assert.equal(await openPort(control, port + 1), false, "nothing listens inside");
  assert.throws(() => boxCommand({ ...spec, control: join(spec.project, "c.sock") }, ["true"]), /control socket/);
});

