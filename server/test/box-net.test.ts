import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { LineProcess } from "../src/lines.ts";
import { boxCommand, which } from "../src/box.ts";
import { forgetPorts, openPort, serving } from "../src/box-port.ts";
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
for (const how of ["closing the engine", "SIGKILL to its group", "the end of pasta alone"]) {
  test(`${how} takes everything in the box`, { skip }, async (t) => {
    const spec = await make("kill-" + how.length);
    const mark = marker();
    t.after(reap(mark));
    const { command, args } = boxCommand(spec, ["bash", "-c", stubborn(mark)]);
    const engine = new LineProcess("the box", { command, args, cwd: spec.project });
    assert.ok(await until(() => living(mark).length === 2));
    if (how.startsWith("closing")) await engine.close();
    else process.kill(how.startsWith("SIGKILL") ? -engine.proc.pid! : engine.proc.pid!, "SIGKILL");
    assert.ok(await until(() => living(mark).length === 0), `left: ${living(mark)}`);
  });
}

// Ubuntu's AppArmor profile keeps pasta from ending what it started, and a killed app cannot do it either.
const held = existsSync("/etc/apparmor.d/usr.bin.pasta") && "AppArmor holds pasta back here";
test("the box dies when the app is killed", { skip: skip || held }, async (t) => {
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

test("openPort finds the server in the box, whichever address it took; the box cannot reach the control socket", { skip: skip || (which("pesto") ? false : "no pesto") }, async (t) => {
  const spec = await make("dev");
  const control = join(home, "Work/c.sock");
  const taken = await serve(t, "HOST");
  const port = 20_000 + Math.floor(Math.random() * 10_000);
  const script = `const listen = (port, host, body) => require("node:http").createServer((q, r) => (q.url === "/end" ? process.exit() : r.end(body))).listen(port, host);
    listen(${port}, "127.0.0.1", "old address");
    listen(${port + 1}, "::1", "new address");
    listen(${taken}, "127.0.0.1", "from the box");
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
  const page = async (at: number | null, host = "127.0.0.1") => (await fetch(`http://${host}:${at}/`, { headers: { connection: "close" } })).text();
  await assert.rejects(page(port));
  assert.equal(await serving(control), false);
  assert.equal(await openPort(control, port), port);
  assert.equal(await openPort(control, port), port);
  assert.equal(await page(port), "old address");
  assert.equal(await openPort(control, port + 1), port + 1);
  assert.equal(await page(port + 1, "[::1]"), "new address");
  const other = await openPort(control, taken);
  assert.notEqual(other, taken, "this computer has a server of its own on that port");
  assert.deepEqual([await page(taken), await page(other)], ["HOST", "from the box"]);
  assert.equal(await openPort(control, port + 2), null, "nothing listens there");
  assert.equal(await openPort(join(home, "Work/none.sock"), taken), taken, "started outside the box");
  assert.equal(await serving(control), true);
  assert.equal(await serving(control, 0), false, "opened too long ago");
  await fetch(`http://127.0.0.1:${port}/end`).catch(() => {});
  assert.ok(await until(async () => !(await serving(control))));
  assert.equal(await openPort(control, port), null);
  assert.throws(() => boxCommand({ ...spec, control: join(spec.project, "c.sock") }, ["true"]), /control socket/);
});

test("a port opened for one run is never taken for another's, nor for what comes after the box", { skip: skip || (which("pesto") ? false : "no pesto") }, async (t) => {
  const port = 20_000 + Math.floor(Math.random() * 10_000);
  const box = async (name: string, says: string | null) => {
    const spec = await make(name);
    const control = join(home, "Work", name + ".sock");
    const script = `console.log("up"); setInterval(() => {}, 1000);${says ? ` require("node:http").createServer((q, r) => r.end("${says}")).listen(${port}, "127.0.0.1");` : ""}`;
    const { command, args } = boxCommand({ ...spec, control, extraReadOnly: [node] }, [process.execPath, "-e", script]);
    const engine = new LineProcess("the box", { command, args, cwd: spec.project });
    t.after(() => engine.close());
    let up = false;
    engine.proc.stdout.on("data", () => (up = true));
    assert.ok(await until(() => up));
    return { control, engine };
  };
  const page = async (at: number | null) => (await fetch(`http://127.0.0.1:${at}/`, { headers: { connection: "close" } })).text();
  const a = await box("one", "one");
  const b = await box("two", null);
  assert.deepEqual(await Promise.all([openPort(a.control, port), openPort(a.control, port)]), [port, port], "a double click");
  assert.equal(await openPort(b.control, port), null);
  assert.equal(await openPort(join(home, "Work/asleep.sock"), port), null);
  // The first box ends; a server of his own takes the port, and the run gets a new box.
  await a.engine.close();
  forgetPorts(a.control);
  const own = createServer((q, r) => void r.end("his own")).listen(port, "127.0.0.1");
  t.after(() => own.close());
  assert.equal(await serving(a.control), false);
  rmSync(a.control, { force: true });
  await box("one", "one again");
  const at = await openPort(a.control, port);
  assert.deepEqual([await page(at), await page(port)], ["one again", "his own"]);
});
