// A terminal's shell lives with its run: it goes on while he looks elsewhere, its server can be reached, and it
// ends on Stop, with the run, with Stolos, when long forgotten, or to make room for a newer one.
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
    const seen = { pid: 0, said: "", numbers: [] as number[] };
    const req = http.request({ host: "127.0.0.1", port: ctx.port, path: `/api/sessions/${id}/terminal/stream`, headers: { host: headers.host } }, (res) => {
      let buffer = "";
      res.on("data", (chunk) => {
        const frames = (buffer += chunk).split("\n\n");
        buffer = frames.pop()!;
        for (const frame of frames) {
          const event = /^event: (\S+)/m.exec(frame)?.[1];
          const data = /^data: (.+)$/m.exec(frame)?.[1];
          if (event === "ready") seen.pid = JSON.parse(data!).pid;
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

test("at most four shells live, and one that was forgotten for long ends", { skip }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shells-"));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shell-"));
  const shells = new Shells(dir, { idleMs: 1200, sweepMs: 100 });
  try {
    const nothing = { output: () => {}, exit: () => {} };
    const watched = await shells.open("watched", project);
    const detach = shells.attach("watched", nothing);
    const pids: number[] = [];
    for (const id of ["one", "two", "three"]) pids.push((await shells.open(id, project)).pid);
    // Used just now, "one" is no longer the one longest idle.
    shells.write("one", "true\n");
    const fifth = await shells.open("five", project);
    await until(() => !alive(pids[1]!), "the longest idle one did not make room");
    assert.deepEqual([watched.pid, pids[0]!, pids[2]!, fifth.pid].map(alive), [true, true, true, true]);
    // Printing keeps one; being looked at keeps one; the others are forgotten.
    shells.write("one", "while true; do echo tick; sleep 0.2; done\n");
    await until(() => !alive(pids[2]!) && !alive(fifth.pid), "a forgotten shell goes on for ever");
    assert.deepEqual([watched.pid, pids[0]!].map(alive), [true, true]);
    detach?.();
    await until(() => !alive(watched.pid), "looked away from and quiet, it goes on for ever");
  } finally {
    shells.dispose();
    for (const made of [dir, project]) fs.rmSync(made, { recursive: true, force: true });
  }
});