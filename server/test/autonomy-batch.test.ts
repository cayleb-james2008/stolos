import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { createHttpServer } from "../src/server.ts";
import { classifyDoorTS } from "../src/door.ts";
import { evaluatePermission } from "../src/policy.ts";
import type { FleetEvent, GateResult, PermissionResolvedData, PolicyAction } from "../src/types.ts";
import { createAskSession } from "./ask.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");
const BATCH_TEXT = "Edit three files and run the check.";
const ONEWAY_TEXT = "Edit one file, then delete an outside file, then run an unknown shell command.";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type PermData = { requestId: string; doorClass?: string; doorReason?: string; reversibleFiles?: string[]; grantCovers?: { edits: boolean; checks: boolean; shellWrites: boolean; checkCommands?: string[] } };
type Json = { status: number; text: string; json: any };

function httpJson(port: number, method: string, url: string, body?: unknown): Promise<Json> {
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
          resolve({ status: res.statusCode || 0, text, json });
        });
      },
    );
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-autonomy-"));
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

function postPerm(t: T, sessionId: string, body: Record<string, unknown>): Promise<Json> {
  return httpJson(t.port, "POST", "/api/sessions/" + encodeURIComponent(sessionId) + "/permission", body);
}

test("three reversible edits: four prompts before, one grant and zero further prompts after", async () => {
  const t = await setup();
  try {
    const plain = await createAskSession(t.engine, t.project.id);
    const plainTurn = await t.engine.prompt(plain.session.id, BATCH_TEXT);
    const plainPrompts: PermData[] = [];
    for (let i = 0; i < 4; i++) {
      const ev = await nextPending(t, plain.session.id);
      const data = ev.data as PermData;
      plainPrompts.push(data);
      assert.equal(data.doorClass, "reversible");
      assert.ok(data.reversibleFiles && data.reversibleFiles.length > 0, "file list is shown");
      const res = await t.engine.resolvePermission(plain.session.id, data.requestId, "allow_once");
      assert.deepEqual(res, { ok: true });
    }
    const plainGate = await waitTurn(t, plainTurn.turnId);
    assert.equal(plainGate.receiptText.split("\n").filter((l) => l.startsWith("approval edit ")).length, 3, "every edit records its approval and tier");
    assert.ok(plainGate.receiptText.split("\n").filter((l) => l.startsWith("approval edit ")).every((l) => /^approval edit \d+ user_approval reversible /.test(l)), "plain approvals record the user approval and tier");
    assert.equal(plainPrompts.length, 4, "four individual prompts without a grant");
    assert.equal(t.events.filter((e) => e.sessionId === plain.session.id && e.type === "permission.request").length, 4);
    assert.equal(t.events.filter((e) => e.sessionId === plain.session.id && e.type === "permission.grant").length, 0);

    const grantedDir = path.join(t.dir, "project-granted");
    fs.mkdirSync(grantedDir);
    const grantedProject = t.store.addProject(grantedDir);
    const granted = await createAskSession(t.engine, grantedProject.id);
    const turn = await t.engine.prompt(granted.session.id, BATCH_TEXT);
    const first = await nextPending(t, granted.session.id);
    const firstData = first.data as PermData;
    assert.deepEqual(firstData.reversibleFiles, ["a.txt", "b.txt", "c.txt"]);
    assert.deepEqual(firstData.grantCovers, { edits: true, checks: true, shellWrites: true }, "edit turns keep the full edit grant scope");
    const res = await postPerm(t, granted.session.id, {
      requestId: firstData.requestId,
      optionId: "allow_once",
      grantReversible: true,
    });
    assert.equal(res.status, 200, res.text);
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(gate.verdict, "VERIFIED");
    const reqs = t.events.filter((e) => e.sessionId === granted.session.id && e.type === "permission.request");
    const grants = t.events.filter((e) => e.sessionId === granted.session.id && e.type === "permission.grant");
    const resolved = t.events.filter(
      (e): e is FleetEvent & { data: PermissionResolvedData } =>
        e.sessionId === granted.session.id && e.type === "permission.resolved",
    );
    assert.equal(reqs.length, 1, "only the grant prompt is shown");
    assert.equal(grants.length, 1, "one per-turn grant");
    assert.equal(grants[0].data.turnId, turn.turnId);
    assert.equal(resolved.length, 4, "three edits and one check auto-allowed");
    assert.ok(resolved.every((e) => e.data.approval === "batch_approval" && e.data.doorClass === "reversible"));
    for (const rel of ["a.txt", "b.txt", "c.txt"]) {
      assert.equal(fs.readFileSync(path.join(grantedDir, rel), "utf8"), rel[0] + "\n");
    }
    // The grant ends with the turn: a new turn in the same run asks again.
    const nextTurn = await t.engine.prompt(granted.session.id, BATCH_TEXT);
    const again = await nextPending(t, granted.session.id);
    assert.notEqual((again.data as PermData).requestId, firstData.requestId);
    assert.equal(
      t.events.filter((e) => e.sessionId === granted.session.id && e.type === "permission.request").length,
      2,
      "a grant from the previous turn does not auto-allow the next turn",
    );
    await t.engine.resolvePermission(granted.session.id, (again.data as PermData).requestId, "reject_once");
    await waitTurn(t, nextTurn.turnId);
  } finally {
    await t.close();
  }
});

test("a one-way door still asks after the grant and refuses a batch grant", async () => {
  const t = await setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, ONEWAY_TEXT);
    const first = await nextPending(t, session.id);
    const edit = first.data as PermData;
    assert.equal(edit.doorClass, "reversible");
    const grant = await postPerm(t, session.id, { requestId: edit.requestId, optionId: "allow_once", grantReversible: true });
    assert.equal(grant.status, 200, grant.text);

    const delEv = await nextPending(t, session.id);
    const del = delEv.data as PermData;
    assert.equal(del.doorClass, "one-way");
    assert.equal(del.doorReason, "Deletes outside the workspace; it cannot be undone from Stolos.");
    assert.equal(del.reversibleFiles, undefined, "no batch button data on a one-way door");
    const refused = await postPerm(t, session.id, { requestId: del.requestId, optionId: "allow_once", grantReversible: true });
    assert.equal(refused.status, 400);
    assert.equal(pending(t, session.id)?.data.requestId, del.requestId, "one-way request stays open after refused grant");
    assert.equal((await postPerm(t, session.id, { requestId: del.requestId, optionId: "allow_once" })).status, 200);

    const shellEv = await nextPending(t, session.id);
    const shell = shellEv.data as PermData;
    assert.equal(shell.doorClass, "one-way");
    assert.equal(shell.doorReason, "Shell command cannot be classified as safe and reversible.");
    assert.equal((await postPerm(t, session.id, { requestId: shell.requestId, grantReversible: true, optionId: "allow_once" })).status, 400);
    assert.equal((await postPerm(t, session.id, { requestId: shell.requestId, optionId: "allow_once" })).status, 200);
    await waitTurn(t, turn.turnId);

    const resolved = t.events.filter(
      (e): e is FleetEvent & { data: PermissionResolvedData } =>
        e.sessionId === session.id && e.type === "permission.resolved",
    );
    assert.equal(resolved.length, 3);
    assert.equal(resolved[0].data.approval, "batch_approval");
    assert.equal(resolved[1].data.approval, "user_approval");
    assert.equal(resolved[2].data.approval, "user_approval");
    assert.equal(resolved[1].data.doorClass, "one-way");
    assert.equal(resolved[2].data.doorClass, "one-way");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "grant-one.txt"), "utf8"), "granted\n");
  } finally {
    await t.close();
  }
});

test("a check-only card carries check scope and no edits, and one grant covers the check", async () => {
  const t = await setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/check-only-pass");
    const first = await nextPending(t, session.id);
    const data = first.data as PermData;
    assert.equal(data.doorClass, "reversible");
    assert.deepEqual(data.grantCovers, { edits: false, checks: true, shellWrites: false, checkCommands: ["npm test"] });
    assert.equal(data.reversibleFiles, undefined, "a check-only card has no file list");
    const res = await postPerm(t, session.id, { requestId: data.requestId, optionId: "allow_once", grantReversible: true });
    assert.equal(res.status, 200, res.text);
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(gate.verdict, "CHECK_PASSED");
    assert.equal(gate.edits.length, 0);
    assert.equal(gate.checks.length, 1);
    assert.equal(gate.checks[0].approval, "batch_approval");
    assert.equal(gate.checks[0].doorReason, "Runs a check command; no external effect.");
    assert.match(gate.receiptText, /^approval check 0 batch_approval reversible Runs%20a%20check%20command%3B%20no%20external%20effect\./m);
    assert.equal(/^approval edit /m.test(gate.receiptText), false, "no edit approval line on a check-only turn");
    assert.equal(t.events.filter((e) => e.sessionId === session.id && e.type === "permission.request").length, 1);
  } finally {
    await t.close();
  }
});

test("a later check in a check-only turn lists the check command group on its card", async () => {
  const t = await setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/b54-check-series");
    const first = (await nextPending(t, session.id)).data as PermData;
    assert.deepEqual(first.grantCovers, { edits: false, checks: true, shellWrites: false, checkCommands: ["npm test"] });
    assert.equal((await t.engine.resolvePermission(session.id, first.requestId, "allow_once")).ok, true);
    const second = (await nextPending(t, session.id)).data as PermData;
    assert.equal(second.requestId === first.requestId, false);
    assert.deepEqual(second.grantCovers, { edits: false, checks: true, shellWrites: false, checkCommands: ["node --test", "npm test"] });
    assert.equal((await postPerm(t, session.id, { requestId: second.requestId, optionId: "allow_once", grantReversible: true })).status, 200);
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(gate.verdict, "CHECK_PASSED");
    assert.equal(gate.edits.length, 0);
    assert.equal(gate.checks.length, 2);
    assert.deepEqual(gate.checks.map((c) => c.approval), ["user_approval", "batch_approval"]);
    assert.equal(fs.existsSync(path.join(t.projectDir, "note.txt")), false);
  } finally {
    await t.close();
  }
});

test("every auto-allowed edit has a receipt line naming the batch approval", async () => {
  const t = await setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, BATCH_TEXT);
    const first = await nextPending(t, session.id);
    const data = first.data as PermData;
    assert.equal((await postPerm(t, session.id, { requestId: data.requestId, grantReversible: true, optionId: "allow_once" })).status, 200);
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(gate.edits.length, 3);
    assert.equal(gate.checks.length, 1);
    const lines = gate.receiptText.split("\n");
    const editLines = lines.filter((l) => l.startsWith("approval edit "));
    const checkLines = lines.filter((l) => l.startsWith("approval check "));
    assert.equal(editLines.length, 3, "one approval line per auto-allowed edit");
    assert.equal(checkLines.length, 1, "one approval line for the auto-allowed check");
    for (const line of [...editLines, ...checkLines]) {
      assert.match(line, /^approval (edit|check) \d+ batch_approval reversible \S+/);
    }
    assert.ok(editLines.some((l) => l.includes("Edits%20a%20workspace%20file")), "plain reason is recorded");
    const loggedGrant = t.store.readEvents(session.id).find((e) => e.type === "permission.grant");
    assert.equal((loggedGrant?.data as { turnId?: string }).turnId, turn.turnId);
  } finally {
    await t.close();
  }
});

test("a granted fs/write_text_file auto-allows the edit and its check with batch receipts", async () => {
  const t = await setup();
  try {
    const { session } = await createAskSession(t.engine, t.project.id);
    const turn = await t.engine.prompt(session.id, "/fs-write");
    const first = (await nextPending(t, session.id)).data as { requestId: string; toolCallId?: string };
    assert.equal(String(first.toolCallId).startsWith("call_fs_write_"), true);
    assert.equal((await postPerm(t, session.id, { requestId: first.requestId, optionId: "allow_once", grantReversible: true })).status, 200);
    const gate = await waitTurn(t, turn.turnId);
    assert.equal(gate.verdict, "VERIFIED");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "via-fs.txt"), "utf8"), "from fs\n");
    const resolved = t.events.filter((e) => e.sessionId === session.id && e.type === "permission.resolved");
    assert.equal(resolved.length, 2);
    assert.ok(resolved.every((e) => e.data.approval === "batch_approval"));
    assert.equal(t.events.filter((e) => e.sessionId === session.id && e.type === "permission.request").length, 1);
    assert.match(gate.receiptText, /^approval edit 0 batch_approval reversible /m);
    assert.match(gate.receiptText, /^approval check 0 batch_approval reversible /m);
  } finally {
    await t.close();
  }
});

test("an unclassifiable shell command is treated as one-way", () => {
  const act = (target: string): PolicyAction => ({ kind: "execute", name: "shell", pathScope: "none", target });
  const generic = "Shell command cannot be classified as safe and reversible.";
  const readOnly = "Read-only shell command; approve it one at a time because it is not an edit or check.";
  for (const [command, reason] of [
    ["python3 mystery.py", generic], ["./run.sh", generic], ["npm test | cat", generic],
    ["git diff --output=/tmp/x", generic], ["rg --pre ./evil.sh foo", generic], ["cat /etc/passwd", readOnly],
  ] as const) {
    const verdict = classifyDoorTS(act(command));
    assert.equal(verdict.doorClass, "one-way", command + " door");
    assert.equal(verdict.doorReason, reason, command + " reason");
    const res = evaluatePermission(
      [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
      "allow_once",
      { action: act(command) },
    );
    assert.equal(res.allowed, true);
    assert.equal(res.doorClass, "one-way", command + " policy door");
    assert.equal(res.doorReason, verdict.doorReason, command + " policy reason");
  }
  assert.deepEqual(classifyDoorTS(act("rm notes.txt")), {
    doorClass: "one-way",
    doorReason: "Shell delete cannot be undone automatically and may target files outside the workspace.",
  });
  const check = classifyDoorTS(act("node --test"));
  assert.deepEqual(check, { doorClass: "reversible", doorReason: "Runs a check command; no external effect." });
});
