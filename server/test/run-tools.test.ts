// His tool servers in a run with fx: offered at the start, reached through the door, and asked about at first use.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fixture, skip } from "./run-harness.ts";
import type { Connections } from "../src/connections.ts";

const FAKE = path.join(import.meta.dirname, "fixtures", "fake-tools.mjs");

/** His OpenCode has one tool server, the fake one, for the length of a test. */
function withServer(t: { after: (fn: () => unknown) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "opencode-"));
  const old = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = dir;
  fs.mkdirSync(path.join(dir, "opencode"), { recursive: true });
  fs.writeFileSync(path.join(dir, "opencode", "opencode.json"), JSON.stringify({ mcp: { blender: { type: "local", command: [process.execPath, FAKE], environment: {} } } }));
  t.after(() => {
    if (old === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = old;
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

test("a run with fx reaches a tool server after he says yes, and is told about it", { skip }, async (t) => {
  withServer(t);
  const connections = { fxSettings: async () => ({ json: {}, env: [] }) } as unknown as Connections;
  const f = await fixture(t, { connections });
  await f.runs.prompt(f.id, f.script({ do: [{ door: ["move", { name: "chair" }, "blender"] }] }));
  const card = await f.until(() => f.of("ask").find((a) => a.kind === "tool"), "the tool card");
  assert.equal(card.title, "Use Blender?");
  assert.match(card.detail, /works on your computer, outside the box/);
  await f.runs.answer(f.id, card.id, "run");
  await f.until(() => f.of("turn.ended").length, "turn end");
  assert.equal(f.notes("door")[0].answer, 'Moved {"name":"chair"}');

  const started = f.notes("session/new")[0];
  const blender = started.mcp.find((s: any) => s.name === "blender");
  assert.ok(blender, "fx gets one address for each server");
  assert.match(blender.url, new RegExp("/door/" + f.id + "/blender$"));
  assert.deepEqual(blender._meta, { fx: { alwaysLoaded: false } });
  assert.equal(started.settings.permission["mcp_blender_*"], "allow");
  assert.equal(started.settings.permission["mcp_stolos_*"], "allow");
  assert.match(started.system, /Tool servers: blender\./);
  assert.match(started.system, /work on his computer, not in the box/);
  assert.match(started.system, /asked the first time you use one/);
});

test("a no keeps the tool server unused in this run", { skip }, async (t) => {
  withServer(t);
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ door: ["move", { name: "chair" }, "blender"] }] }));
  const card = await f.until(() => f.of("ask").find((a) => a.kind === "tool"), "the tool card");
  await f.runs.answer(f.id, card.id, "no");
  await f.until(() => f.of("turn.ended").length, "turn end");
  assert.match(f.notes("door")[0].answer, /^The user said no to Blender in this run\./);
});

test("a picture a tool sends back is kept, announced, and goes when the run is removed", { skip }, async (t) => {
  withServer(t);
  const f = await fixture(t);
  await f.runs.prompt(f.id, f.script({ do: [{ door: ["look", {}, "blender"] }] }));
  const card = await f.until(() => f.of("ask").find((a) => a.kind === "tool"), "the tool card");
  await f.runs.answer(f.id, card.id, "run");
  await f.until(() => f.of("turn.ended").length, "turn end");
  const event = f.of("tool.pictures")[0];
  assert.deepEqual(event, { server: "blender", tool: "look", names: ["000001.png"] });
  const file = path.join(f.store.dir, "pictures", f.id, "000001.png");
  assert.equal(fs.existsSync(file), true);
  assert.equal(fs.readFileSync(file).subarray(0, 4).toString("hex"), "89504e47", "a real PNG is saved");
  await f.runs.remove(f.id);
  assert.equal(fs.existsSync(path.join(f.store.dir, "pictures", f.id)), false);
});
