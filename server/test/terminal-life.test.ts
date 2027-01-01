// A terminal's shell lives with its run: it goes on while he looks elsewhere, its server can be reached, and it
// ends on Stop, with the run, with Stolos, or to make room for a newer one. Being quiet ends nothing.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { boxStatus, which } from "../src/box.ts";
import { Shells } from "../src/run/shells.ts";
import { boot, request } from "./server-kit.ts";

const skip = !boxStatus().ready;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
/** Whether a process with this in its command line runs anywhere on the computer. */
const running = (words: string) =>
  fs.readdirSync("/proc").some((pid) => {
    try {
      return /^\d+$/.test(pid) && fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").includes(words);
    } catch {
      return false; // gone meanwhile
    }
  });
const until = async (what: () => boolean | Promise<boolean>, why: string) => {
  for (let i = 0; i < 100; i++) {
    if (await what()) return;
    await sleep(50);
  }
  assert.fail(why);
};

async function setup() {
  const ctx = await boot();
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shell-"));
  const headers = { host: `127.0.0.1:${ctx.port}`, "content-type": "application/json" };
  const post = async (url: string, body: unknown = {}) => JSON.parse((await request(ctx.port, "POST", url, { headers, body: JSON.stringify(body) })).text);
  const projectId = (await post("/api/projects", { path: project })).project.id;
  const run = async () => (await post("/api/sessions", { projectId })).session.id as string;
  /** One look at a run's terminal, as the drawer holds it open. */
  const look = async (id: string) => {
    const seen = { pid: 0, room: false, said: "", numbers: [] as number[] };
    const req = http.request({ host: "127.0.0.1", port: ctx.port, path: `/api/sessions/${id}/terminal/stream`, headers: { host: headers.host } }, (res) => {
      let buffer = "";
      res.on("data", (chunk) => {
        const frames = (buffer += chunk).split("\n\n");
        buffer = frames.pop()!;
        for (const frame of frames) {
          const event = /^event: (\S+)/m.exec(frame)?.[1];
          const data = /^data: (.+)$/m.exec(frame)?.[1];
          if (event === "ready") {
            const ready = JSON.parse(data!);
            seen.room = Boolean(ready.room);
            seen.pid = ready.pid;
          }
          if (event === "output") {
            const chunk = JSON.parse(data!);
            seen.said += chunk.data;
            seen.numbers.push(chunk.n);
          }
        }
      });
    });
    req.on("error", () => {});
    req.end();
    await until(() => seen.pid > 0, "no shell came");
    return { seen, away: () => req.destroy() };
  };
  const type = (id: string, command: string) => post(`/api/sessions/${id}/terminal/input`, { command });
  return {
    ...ctx, post, run, look, type,
    cleanup: async () => {
      await ctx.runs.dispose();
      ctx.server.closeAllConnections();
      ctx.server.close();
      for (const dir of [project, ctx.dir]) fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("the shell goes on while he looks elsewhere, and its output is there when he comes back", { skip }, async () => {
  const t = await setup();
  try {
    const id = await t.run();
    const first = await t.look(id);
    await t.type(id, "echo first; (sleep 0.5; echo printed while away) &");
    await until(() => first.seen.said.includes("first"), "nothing was printed");
    first.away();
    await sleep(900);
    assert.ok(alive(first.seen.pid), "the shell stopped when he looked away");
    const again = await t.look(id);
    assert.equal(again.seen.pid, first.seen.pid, "another shell");
    await until(() => again.seen.said.includes("printed while away"), "what was printed meanwhile is lost");
    // Each part keeps its number, so that the screen takes only what it has not seen.
    assert.deepEqual(again.seen.numbers.slice(0, first.seen.numbers.length), first.seen.numbers);
    assert.deepEqual(again.seen.numbers, again.seen.numbers.map((_, i) => i + 1));
    again.away();
  } finally {
    await t.cleanup();
  }
});

test("a server he starts there can be reached after he looks away, and Stop ends it", { skip: skip || !which("pesto") }, async () => {
  const t = await setup();
  try {
    const id = await t.run();
    const first = await t.look(id);
    await t.type(id, "python3 -m http.server 3111 >/dev/null 2>&1 & sleep 0.5; echo serving");
    await until(() => first.seen.said.includes("serving"), "the server did not start");
    first.away();
    await sleep(300);
    const { port } = await t.post(`/api/sessions/${id}/open-port`, { port: 3111 });
    assert.ok(port, "nothing answers: Preview cannot reach what he started");
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
    assert.equal((await t.post(`/api/sessions/${id}/terminal/stop`)).stopped, true);
    await until(async () => !(await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)), "the server outlived Stop");
    await until(() => !alive(first.seen.pid), "the shell outlived Stop");
  } finally {
    await t.cleanup();
  }
});

test("deleting the run ends its shell, and so does Stolos ending", { skip }, async () => {
  const t = await setup();
  try {
    const [gone, kept] = [await t.run(), await t.run()];
    const a = await t.look(gone);
    const b = await t.look(kept);
    a.away();
    b.away();
    await t.post(`/api/sessions/${gone}/remove`);
    await until(() => !alive(a.seen.pid), "the shell of a deleted run goes on");
    assert.ok(alive(b.seen.pid));
    await t.runs.dispose();
    await until(() => !alive(b.seen.pid), "a shell outlived Stolos");
  } finally {
    await t.cleanup();
  }
});

test("a shell nobody looks at and that prints nothing stays", { skip }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shells-"));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shell-"));
  // A day of the clock goes by at once.
  t.mock.timers.enable({ apis: ["setInterval", "Date"] });
  const shells = new Shells(dir);
  try {
    const { pid } = await shells.open("quiet", project);
    t.mock.timers.tick(24 * 3600_000);
    await sleep(300);
    assert.ok(alive(pid), "a quiet shell was stopped: a dev server that prints nothing is just that");
  } finally {
    shells.dispose();
    for (const made of [dir, project]) fs.rmSync(made, { recursive: true, force: true });
  }
});

test("eight shells live at once; the longest idle one makes room, and its terminal says why", { skip }, async () => {
  const t = await setup();
  try {
    const ids: string[] = [];
    const pids: number[] = [];
    for (let i = 0; i < 8; i++) {
      ids.push(await t.run());
      const look = await t.look(ids[i]!);
      pids.push(look.seen.pid);
      look.away();
      await sleep(30);
    }
    assert.ok(pids.every(alive), "fewer than eight may live");
    const ninth = await t.look(await t.run());
    await until(() => !alive(pids[0]!), "the longest idle one did not make room");
    assert.ok(pids.slice(1).every(alive), "more than one went");
    assert.equal(ninth.seen.room, false);
    ninth.away();
    const back = await t.look(ids[0]!);
    assert.equal(back.seen.room, true, "it came back without a word");
    assert.notEqual(back.seen.pid, pids[0]);
    back.away();
  } finally {
    await t.cleanup();
  }
});

test("when all are looked at, the one that has to go is told why at once", { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shells-"));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shell-"));
  const shells = new Shells(dir);
  try {
    const told: unknown[] = [];
    for (let i = 0; i < 8; i++) {
      await shells.open("run-" + i, project);
      shells.attach("run-" + i, { output: () => {}, exit: (said) => told.push([i, said.room]) });
      await sleep(5);
    }
    await shells.open("run-8", project);
    assert.deepEqual(told, [[0, true]]);
    // Told already, so not again when it is opened anew.
    assert.equal(shells.madeRoom("run-0"), false);
  } finally {
    shells.dispose();
    for (const made of [dir, project]) fs.rmSync(made, { recursive: true, force: true });
  }
});

test("Stop ends what runs in the terminal, not only its shell", { skip }, async () => {
  const t = await setup();
  try {
    const id = await t.run();
    const look = await t.look(id);
    const seconds = 90_000 + (process.pid % 9_999);
    await t.type(id, `sleep ${seconds}`);
    await until(() => running(`sleep\0${seconds}\0`), "it did not start");
    look.away();
    assert.equal((await t.post(`/api/sessions/${id}/terminal/stop`)).stopped, true);
    await until(() => !running(`sleep\0${seconds}\0`), "what ran in the terminal outlived Stop");
  } finally {
    await t.cleanup();
  }
});

test("a shell that is stopped while it still starts leaves nothing behind", { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shells-"));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shell-"));
  const shells = new Shells(dir);
  try {
    for (const ms of [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 50]) {
      await shells.open("run", project);
      await sleep(ms);
      shells.stop("run");
    }
    await until(() => !running(project), "a box that was still starting stayed behind");
  } finally {
    shells.dispose();
    for (const made of [dir, project]) fs.rmSync(made, { recursive: true, force: true });
  }
});
