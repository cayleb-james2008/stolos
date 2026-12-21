import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { createHttpServer } from "../src/server.ts";
import { parseShellWrite, SHELL_WRITE_REASON, SHELL_WRITE_UNSNAPSHOTTABLE_REASON } from "../src/shell-write.ts";
import type { FleetEvent, GateResult, PermissionResolvedData } from "../src/types.ts";
import { createAskSession } from "./ask.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type PermData = { requestId: string; doorClass?: string; doorReason?: string; reversibleFiles?: string[] };

function httpJson(port: number, method: string, url: string, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      { host: "127.0.0.1", port, path: url, method, headers: payload ? { "content-type": "application/json" } : {} },
      (res) => {
        let text = "";
        res.on("data", (d) => (text += d.toString()));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // non-json
          }
          resolve({ status: res.statusCode || 0, json });
        });
      },
    );
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-b49-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const events: FleetEvent[] = [];
  engine.subscribe((e) => events.push(e));
  const project = store.addProject(projectDir);
  const server = createHttpServer({ engine, store, staticDir: path.join(dir, "web"), port: 1 });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  const close = async () => {
    engine.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { dir, projectDir, store, engine, events, project, port, close };
}
type T = Awaited<ReturnType<typeof setup>>;

function pending(t: T, sessionId: string) {
  const reqs = t.events.filter((e) => e.sessionId === sessionId && e.type === "permission.request");
  const done = new Set(t.events.filter((e) => e.type === "permission.resolved").map((e) => e.data.requestId));
  return reqs.find((e) => !done.has(e.data.requestId)) || null;
}
async function nextPending(t: T, sessionId: string, timeout = 8000): Promise<FleetEvent> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = pending(t, sessionId);
    if (found) return found;
    await sleep(20);
  }
  throw new Error("timed out waiting for a pending permission request");
}
async function waitTurn(t: T, turnId: string, timeout = 12000): Promise<GateResult> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const ended = t.events.find((e) => e.type === "turn.ended" && e.data.turnId === turnId);
    const gate = t.events.find((e) => e.type === "gate" && e.data.turnId === turnId);
    if (ended && gate) return (gate.data as { result: GateResult }).result;
    await sleep(25);
  }
  throw new Error("timed out waiting for turn " + turnId);
}
function postPerm(t: T, sessionId: string, body: Record<string, unknown>) {
  return httpJson(t.port, "POST", "/api/sessions/" + encodeURIComponent(sessionId) + "/permission", body);
}
function resolved(t: T, sessionId: string): PermissionResolvedData[] {
  return t.events
    .filter((e) => e.sessionId === sessionId && e.type === "permission.resolved")
    .map((e) => e.data as PermissionResolvedData);
}

test("B49 parser accepts only simple inside-workspace redirect writes", () => {
  assert.deepEqual(parseShellWrite("printf hello > notes.txt"), { targets: ["notes.txt"] });
  assert.deepEqual(parseShellWrite("echo hi >> notes.txt"), { targets: ["notes.txt"] });
  assert.deepEqual(parseShellWrite("printf 'new\\n' > shell.txt"), { targets: ["shell.txt"] });
  assert.equal(parseShellWrite("printf hi > ../outside.txt"), null);
  assert.equal(parseShellWrite("printf hi > /tmp/outside.txt"), null);
  assert.equal(parseShellWrite("rm notes.txt"), null);
  assert.equal(parseShellWrite("make deploy"), null);
  assert.equal(parseShellWrite("echo hi > notes.txt; rm notes.txt"), null);
  assert.equal(parseShellWrite("curl https://example.com > notes.txt"), null);
  assert.equal(parseShellWrite("printf hi > .git/config"), null);
});

test("B49 printf hello > notes.txt is reversible, covered by the turn grant, and undo restores it", async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.projectDir, "notes.txt"), "old\n");
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/b49-shell-write");
    const pendingEv = await nextPending(t, session.id);
    const data = pendingEv.data as PermData;
    assert.equal(data.doorClass, "reversible");
    assert.equal(data.doorReason, SHELL_WRITE_REASON);
    assert.deepEqual(data.reversibleFiles, ["notes.txt"]);
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, grantReversible: true, optionId: "allow_once" })).status, 200);
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(fs.readFileSync(path.join(t.projectDir, "notes.txt"), "utf8"), "hello");
    assert.equal(gate.edits.length, 1);
    assert.equal(gate.edits[0].kind, "shell");
    assert.equal(gate.edits[0].approval, "batch_approval");
    assert.equal(gate.edits[0].doorClass, "reversible");
    assert.match(gate.receiptText, /^approval edit 0 batch_approval reversible Writes%20files%20inside%20the%20workspace/m);
    assert.doesNotMatch(gate.receiptText, /^approval edit .* one-way /m);
    assert.notEqual(gate.verdict, "FAILED");
    assert.deepEqual(resolved(t, session.id)[0].doorClass, "reversible");
    assert.equal(resolved(t, session.id)[0].approval, "batch_approval");

    const undone = await t.engine.undoTurn(session.id, turn.turnId);
    assert.equal(undone.status, "undone");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "notes.txt"), "utf8"), "old\n");
  } finally {
    await t.close();
  }
});

test("B50 a reversible edit grant covers several edits and a following inside-workspace shell write with one prompt", async () => {
  const t = await setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/b50-edit-and-shell");
    const data = (await nextPending(t, session.id)).data as PermData;
    assert.equal(data.doorClass, "reversible");
    assert.equal(data.doorReason, "Edits a workspace file; a snapshot is saved before the write.");
    assert.deepEqual(data.reversibleFiles, ["note-a.txt", "note-b.txt", "note-c.txt", "notes.txt"]);
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, grantReversible: true, optionId: "allow_once" })).status, 200);
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(t.events.filter((e) => e.sessionId === session.id && e.type === "permission.request").length, 1, "one prompt covers three edits and the shell write");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "note-a.txt"), "utf8"), "one\n");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "note-b.txt"), "utf8"), "two\n");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "note-c.txt"), "utf8"), "three\n");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "notes.txt"), "utf8"), "hello");
    assert.equal(gate.edits.length, 4);
    assert.ok(gate.edits.every((e) => e.approval === "batch_approval" && e.doorClass === "reversible"));
    const lines = gate.receiptText.split("\n").filter((l) => /^approval edit \d+ /.test(l));
    assert.equal(lines.length, 4);
    const reasonOf = (line: string) => decodeURIComponent(line.split(" ").slice(5).join(" "));
    for (const line of lines.slice(0, 3)) {
      assert.match(line, /^approval edit \d+ batch_approval reversible /);
      assert.equal(reasonOf(line), "Edits a workspace file; a snapshot is saved before the write.");
    }
    assert.match(lines[3], /^approval edit 3 batch_approval reversible /);
    assert.equal(reasonOf(lines[3]), SHELL_WRITE_REASON);
    assert.equal(gate.verdict, "UNPROVEN");
    assert.equal(gate.summary, "No check found, so this edit is unproven.");
    assert.doesNotMatch(gate.receiptText, /^approval edit .* one-way /m);
  } finally {
    await t.close();
  }
});

test("B50 several reversible edits followed by one one-way shell command ask twice total", async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.projectDir, "notes.txt"), "keep\n");
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/b50-edits-and-oneway");
    const first = (await nextPending(t, session.id)).data as PermData;
    assert.equal(first.doorClass, "reversible");
    assert.equal((await postPerm(t, session.id, { requestId: first.requestId, grantReversible: true, optionId: "allow_once" })).status, 200);
    const secondEvent = await nextPending(t, session.id);
    const second = secondEvent.data as PermData;
    assert.equal(second.doorClass, "one-way");
    assert.equal(second.doorReason, "Shell delete cannot be undone automatically and may target files outside the workspace.");
    assert.equal((await postPerm(t, session.id, { requestId: second.requestId, grantReversible: true, optionId: "allow_once" })).status, 400);
    assert.equal((await postPerm(t, session.id, { requestId: second.requestId, optionId: "allow_once" })).status, 200);
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(t.events.filter((e) => e.sessionId === session.id && e.type === "permission.request").length, 2, "three edits use one grant, then the one-way command asks once");
    assert.equal(t.events.filter((e) => e.sessionId === session.id && e.type === "permission.grant").length, 1);
    for (const [name, text] of [["note-a.txt", "one\n"], ["note-b.txt", "two\n"], ["note-c.txt", "three\n"]]) {
      assert.equal(fs.readFileSync(path.join(t.projectDir, name), "utf8"), text);
    }
    assert.equal(fs.existsSync(path.join(t.projectDir, "notes.txt")), false);
    const lines = gate.receiptText.split("\n").filter((l) => /^approval edit \d+ /.test(l));
    assert.equal(lines.length, 4);
    assert.ok(lines.slice(0, 3).every((l) => /^approval edit \d+ batch_approval reversible /.test(l)));
    assert.match(lines[3], /^approval edit 3 user_approval one-way /);
    assert.equal(decodeURIComponent(lines[3].split(" ").slice(5).join(" ")), second.doorReason);
    assert.notEqual(gate.verdict, "FAILED");
  } finally {
    await t.close();
  }
});

test("B49 rm notes.txt stays one-way and is never covered by a grant", async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.projectDir, "notes.txt"), "keep\n");
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/b49-rm");
    const data = (await nextPending(t, session.id)).data as PermData;
    assert.equal(data.doorClass, "one-way");
    assert.equal(data.doorReason, "Shell delete cannot be undone automatically and may target files outside the workspace.");
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, grantReversible: true, optionId: "allow_once" })).status, 400);
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, optionId: "allow_once" })).status, 200);
    const gate = await waitTurn(t, turn.turnId);
    assert.match(gate.receiptText, /^approval edit 0 user_approval one-way Shell%20delete%20cannot/m);
    assert.equal(resolved(t, session.id)[0].approval, "user_approval");
    assert.equal(resolved(t, session.id)[0].doorClass, "one-way");
  } finally {
    await t.close();
  }
});

test("B49 write to ../outside.txt stays one-way and is never covered by a grant", async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.dir, "outside.txt"), "outside\n");
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/b49-outside-write");
    const data = (await nextPending(t, session.id)).data as PermData;
    assert.equal(data.doorClass, "one-way");
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, grantReversible: true, optionId: "allow_once" })).status, 400);
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, optionId: "allow_once" })).status, 200);
    const gate = await waitTurn(t, turn.turnId);
    assert.match(gate.receiptText, /^approval edit 0 user_approval one-way Shell%20command%20cannot%20be%20classified/m);
    assert.equal(fs.readFileSync(path.join(t.dir, "outside.txt"), "utf8"), "outside\n");
  } finally {
    await t.close();
  }
});

test("B49 make deploy stays one-way and is never covered by a grant", async () => {
  const t = await setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/b49-make-deploy");
    const data = (await nextPending(t, session.id)).data as PermData;
    assert.equal(data.doorClass, "one-way");
    assert.equal(data.doorReason, "Shell command cannot be classified as safe and reversible.");
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, grantReversible: true, optionId: "allow_once" })).status, 400);
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, optionId: "allow_once" })).status, 200);
    const gate = await waitTurn(t, turn.turnId);
    assert.match(gate.receiptText, /^approval (edit|check) 0 user_approval one-way Shell%20command%20cannot%20be%20classified/m);
  } finally {
    await t.close();
  }
});

test("B50 an unsnapshottable pending shell write is not listed in the turn grant coverage", async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.projectDir, "big.txt"), Buffer.alloc(2 * 1024 * 1024 + 1, "x"));
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/b50-unsnap-pair");
    const first = (await nextPending(t, session.id)).data as PermData;
    assert.equal(first.doorClass, "reversible");
    assert.deepEqual(first.reversibleFiles, ["note-a.txt"]);
    assert.equal((await postPerm(t, session.id, { requestId: first.requestId, grantReversible: true, optionId: "allow_once" })).status, 200);
    const second = (await nextPending(t, session.id)).data as PermData;
    assert.equal(second.doorClass, "one-way");
    assert.equal(second.doorReason, SHELL_WRITE_UNSNAPSHOTTABLE_REASON);
    assert.equal((await postPerm(t, session.id, { requestId: second.requestId, optionId: "allow_once" })).status, 200);
    await waitTurn(t, turn.turnId);
    assert.equal(fs.readFileSync(path.join(t.projectDir, "note-a.txt"), "utf8"), "one\n");
  } finally {
    await t.close();
  }
});

test("B49 a write the app cannot snapshot is downgraded to one-way", async () => {
  const t = await setup();
  try {
    fs.writeFileSync(path.join(t.projectDir, "big.txt"), Buffer.alloc(2 * 1024 * 1024 + 1, "x"));
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/b49-unsnap");
    const data = (await nextPending(t, session.id)).data as PermData;
    assert.equal(data.doorClass, "one-way");
    assert.equal(data.doorReason, SHELL_WRITE_UNSNAPSHOTTABLE_REASON);
    assert.equal((data.reversibleFiles || []).includes("big.txt"), false, "an unsnapshottable write is not listed as covered by the turn grant");
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, grantReversible: true, optionId: "allow_once" })).status, 400);
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, optionId: "allow_once" })).status, 200);
    await waitTurn(t, turn.turnId);
    const gateEvent = t.events.filter((e) => e.type === "gate").at(-1)!;
    const gate = (gateEvent.data as { result: GateResult }).result;
    assert.match(gate.receiptText, /^approval (edit|check) 0 user_approval one-way This%20shell%20write%20cannot%20be%20snapshotted/m);
  } finally {
    await t.close();
  }
});
