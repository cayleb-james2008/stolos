// `npm run copy`: a second app for trying things out must never use the notes or the data of the installed one.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";

/** Starts one and waits until it answers. */
async function start(dir: string, env: NodeJS.ProcessEnv) {
  const copy = spawn(process.execPath, [path.resolve(import.meta.dirname, "../../scripts/copy.mjs"), dir], { env, stdio: ["ignore", "pipe", "inherit"] });
  let said = "";
  await new Promise<void>((ready, fail) => {
    copy.stdout.on("data", (text) => void ((said += text).includes("listening on") && ready()));
    copy.on("exit", () => fail(new Error("the copy did not start: " + said)));
  });
  const [, app, port] = /^Process (\d+), http:\/\/127\.0\.0\.1:(\d+)/m.exec(said)!;
  return { copy, app: Number(app), port: Number(port), ended: new Promise((done) => copy.once("exit", done)) };
}

test("a copy has its own notes, data and port, a free model, and goes on after a kill", { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-copy-"));
  const port = await new Promise<number>((done) => {
    const probe = net.createServer().listen(0, "127.0.0.1", () => {
      const at = (probe.address() as net.AddressInfo).port;
      probe.close(() => done(at));
    });
  });
  const env = { ...process.env, FLEET_IDE_PORT: String(port), FLEET_IDE_KEY_STORE: path.join(dir, "keys"), FLEET_IDE_VAULT: "/his/notes", FLEET_IDE_DATA: "/his/data" };
  const state = async () => (await fetch("http://127.0.0.1:" + port + "/api/state")).json() as Promise<any>;

  const first = await start(dir, env);
  t.after(() => { try { first.copy.kill("SIGTERM"); } catch {} });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { settings } = await state();
  assert.equal(settings.vaultPath, path.join(dir, "notes"));
  assert.equal(settings.model, null);
  assert.ok(fs.existsSync(path.join(dir, "data", "state.json")));
  await fetch("http://127.0.0.1:" + port + "/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: dir }) });
  await new Promise((done) => setTimeout(done, 500));
  process.kill(first.app, "SIGKILL");
  await first.ended;

  const second = await start(dir, env);
  t.after(() => { try { second.copy.kill("SIGTERM"); } catch {} });
  assert.equal((await state()).projects.length, 1);
  second.copy.kill("SIGTERM");
  await second.ended;
  assert.throws(() => process.kill(second.app, 0), "the app ends with its script");
});

test("when another chat has a copy open, this one takes the next port", { timeout: 30_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-copy-"));
  const other = net.createServer();
  await new Promise<void>((done) => void other.once("error", () => done()).listen(4797, "127.0.0.1", () => done())); // or somebody has it already
  t.after(() => (other.close(), fs.rmSync(dir, { recursive: true, force: true })));
  const { copy, port, ended } = await start(dir, { ...process.env, FLEET_IDE_PORT: "", FLEET_IDE_KEY_STORE: path.join(dir, "keys") });
  t.after(() => { try { copy.kill("SIGTERM"); } catch {} });
  assert.ok(port > 4797);
  assert.equal((await fetch("http://127.0.0.1:" + port + "/api/health")).status, 200);
  copy.kill("SIGTERM");
  await ended;
});
