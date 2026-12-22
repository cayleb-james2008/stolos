// Stop works in every phase, and a restart says honestly what was lost.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip, goodEdit, type Fixture } from "./run-harness.ts";

const SLOW = `import test from "node:test";\ntest("slow", () => new Promise((r) => setTimeout(r, 120000)));\n`;
const slowCheck = [goodEdit, { write: ["slow.test.js", SLOW] }];

async function stopAt(f: Fixture, body: Record<string, unknown>, label: string, reached: () => unknown) {
  await f.runs.prompt(f.id, f.script(body));
  await f.until(reached, label);
  const at = Date.now();
  f.runs.cancel(f.id);
  await f.until(() => f.of("turn.ended").length, "end after stop at " + label);
  assert.ok(Date.now() - at < 15_000, "stop was slow at " + label);
  assert.equal(f.of("result").at(-1).word, "STOPPED");
  assert.equal(f.of("turn.ended").at(-1).stopReason, "cancelled");
  assert.equal(f.store.getSession(f.id)!.status, "idle");
}

test("stop while it works", { skip }, async (t) => {
  const f = await fixture(t);
  await stopAt(f, { do: [goodEdit, { sh: "sleep 100" }] }, "work", () => f.of("tool.call").length > 1);
  assert.equal(f.of("tool.update").at(-1).tool.status, "failed");
  assert.deepEqual(f.of("check"), []);
});

test("stop an engine that ignores the cancel closes it, and the next message resumes", { skip }, async (t) => {
  const f = await fixture(t, { flags: ["ignore-cancel"], cancelGraceMs: 500 });
  await stopAt(f, { do: [{ say: "working" }, { hang: true }] }, "hang", () => f.of("message.delta").length);
  const { result } = await f.go("hello again");
  assert.equal(result.word, "ANSWERED");
  assert.equal(f.notes("session/resume").length, 1);
});

test("stop during the check kills the check", { skip }, async (t) => {
  const f = await fixture(t);
  await stopAt(f, { do: slowCheck }, "check", () => f.of("check").length);
  assert.equal(f.of("check").at(-1).state, "failed");
});

test("stop while a card waits for him", { skip }, async (t) => {
  const f = await fixture(t);
  await stopAt(f, { do: [{ door: ["run_outside", { command: "true", why: "w" }] }] }, "card", () => f.of("ask").length);
  assert.equal(f.of("ask.done").at(-1).choice, null);
  assert.equal(f.of("ask.done").at(-1).by, "stolos");
});

test("a check that runs too long is left unchecked, never repaired", { skip }, async (t) => {
  const f = await fixture(t, { checkTimeoutMs: 2000 });
  const { result } = await f.go({ do: slowCheck });
  assert.equal(result.word, "UNCHECKED", result.line);
  assert.equal(f.notes("prompt").length, 1);
  assert.equal(f.of("check").at(-1).state, "timeout");
});

test("an engine that dies ends the turn honestly and the run stays usable", { skip }, async (t) => {
  const f = await fixture(t);
  const { result, end } = await f.go({ do: [goodEdit, { exit: true }] });
  assert.equal(result.word, "STOPPED");
  assert.equal(end.stopReason, "connection_lost");
  assert.equal(f.store.getSession(f.id)!.status, "error");
  assert.equal((await f.go("still there?")).result.word, "ANSWERED");
});

test("a restart closes an open turn, card, tool and helper", { skip }, async (t) => {
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ helper: { name: "a", profile: "scout", task: "look", hang: true, ms: 1 } }] }));
  await f.until(() => f.of("helper").length, "helper");
  const g = await fixture(t);
  await g.runs.prompt(g.id, g.script({ do: [{ door: ["run_outside", { command: "true", why: "w" }] }] }));
  await g.until(() => g.of("ask").length, "card");
  for (const live of [f, g]) {
    // A turn that already went on once ends like before when Stolos dies again.
    live.runs.events.emit(live.id, "turn.resumed", { turnId: live.of("turn.started").at(-1).turnId });
    live.store.saveNow();
    // What a killed app leaves behind: its data folder, nothing tidied.
    const copy = path.join(live.root, "after-crash");
    fs.cpSync(live.data, copy, { recursive: true, filter: (src) => !src.endsWith(".sock") });
    const { Store } = await import("../src/store.ts");
    const { Runs } = await import("../src/run/runs.ts");
    const store = new Store(copy);
    store.load();
    const runs = new Runs({ store, idleMs: 0 });
    await runs.recovered;
    const log = store.readEvents(live.id, 0);
    await runs.dispose();
    const last = (type: string) => log.filter((e) => e.type === type).at(-1)?.data as any;
    assert.equal(last("result").word, "STOPPED");
    assert.match(last("result").line, /restarted/);
    assert.equal(last("turn.ended").stopReason, "connection_lost");
    assert.equal(store.getSession(live.id)!.status, "idle");
    if (live === f) assert.equal(last("helper").state, "stopped");
    else {
      assert.equal(last("ask.done").choice, null);
      assert.equal(last("tool.update")?.tool.status ?? "failed", "failed");
    }
  }
});

test("fx is closed when idle and resumed at the next message; its /tmp goes with it", { skip }, async (t) => {
  const f = await fixture(t, { idleMs: 300 });
  await f.go({ do: [{ sh: "echo x > /tmp/scratch" }] });
  const tmp = path.join(f.data, "tmp", f.id);
  await f.until(() => !fs.existsSync(tmp), "idle close");
  await f.go("again");
  assert.equal(f.notes("session/resume").length, 1);
});