import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { chainVerifyCommands, isProductEdit, isTestOrCheckConfigPath, shellTouchesCheckConfig } from "../src/autonomy.ts";
import type { FleetEvent, GateResult } from "../src/types.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type PermData = { requestId: string; doorClass?: string; doorReason?: string };

async function setup(opts: { cancelGraceMs?: number } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-autonomy-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  let engine = new Engine({ store, fxPath: FAKE_FX, ...(opts.cancelGraceMs !== undefined ? { cancelGraceMs: opts.cancelGraceMs } : {}) });
  const events: FleetEvent[] = [];
  let unsub = engine.subscribe((e) => events.push(e));
  const project = store.addProject(projectDir);
  return {
    dir,
    projectDir,
    store,
    get engine() {
      return engine;
    },
    events,
    project,
    resetEngine() {
      unsub();
      engine.dispose();
      engine = new Engine({ store, fxPath: FAKE_FX, ...(opts.cancelGraceMs !== undefined ? { cancelGraceMs: opts.cancelGraceMs } : {}) });
      unsub = engine.subscribe((e) => events.push(e));
    },
    close() {
      unsub();
      engine.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
type T = Awaited<ReturnType<typeof setup>>;

async function waitFor<T>(fn: () => T | null | undefined | false, timeout = 12000, label = "condition"): Promise<T> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = fn();
    if (value) return value;
    await sleep(20);
  }
  throw new Error("timed out waiting for " + label);
}

function eventsOf(t: T, sessionId: string, type: string): FleetEvent[] {
  return t.events.filter((e) => e.sessionId === sessionId && e.type === type);
}

function gatesOf(t: T, sessionId: string): GateResult[] {
  return eventsOf(t, sessionId, "gate").map((e) => (e.data as { result: GateResult }).result);
}

function pending(t: T, sessionId: string): FleetEvent | null {
  const reqs = eventsOf(t, sessionId, "permission.request");
  const done = new Set(eventsOf(t, sessionId, "permission.resolved").map((e) => e.data.requestId));
  return reqs.find((e) => !done.has(e.data.requestId)) || null;
}

async function nextPending(t: T, sessionId: string, timeout = 8000): Promise<PermData> {
  return (await waitFor(() => pending(t, sessionId), timeout, "pending permission")).data as PermData;
}

function freshProject(t: T, name: string): { id: string; dir: string } {
  const dir = path.join(t.dir, name);
  fs.mkdirSync(dir, { recursive: true });
  return { id: t.store.addProject(dir).id, dir };
}

test("continuation runs named next steps in the same run with no extra user message or approval click", async () => {
  const t = await setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "/b56-continue");
    await waitFor(() => gatesOf(t, session.id).length >= 3, 12000, "three continuation turns");
    await sleep(120);
    const gates = gatesOf(t, session.id);
    const continuations = eventsOf(t, session.id, "continuation");
    const turns = eventsOf(t, session.id, "turn.started");
    assert.equal(gates.length, 3, "initial step plus two self-started steps");
    assert.equal(turns.length, 3);
    assert.equal(continuations.length, 2);
    assert.deepEqual(
      continuations.map((e) => e.data.label),
      ["write b.txt", "write c.txt"],
    );
    assert.equal(eventsOf(t, session.id, "user.message").length, 1, "no new user message for continuation");
    assert.equal(eventsOf(t, session.id, "permission.request").length, 0, "Auto runs reversible steps without clicks");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "cont-a.txt"), "utf8"), "a\n");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "cont-b.txt"), "utf8"), "b\n");
    assert.equal(fs.readFileSync(path.join(t.projectDir, "cont-c.txt"), "utf8"), "c\n");
    for (const g of gates) {
      assert.ok(g.edits.length >= 1);
      assert.equal(g.edits[0].approval, "auto_approval");
      assert.equal(g.edits[0].doorClass, "reversible");
    }
    assert.match(gates[1].receiptText, /^step continuation 1 3 \S+ write%20b\.txt$/m);
    assert.match(gates[2].receiptText, /^step continuation 2 3 \S+ write%20c\.txt$/m);
    assert.equal(eventsOf(t, session.id, "autonomy.stopped").length, 0);
  } finally {
    await t.close();
  }
});

test("continuation is bounded at 3 self-started steps and then says what is left", async () => {
  const t = await setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "/b56-continue-max");
    const stopped = await waitFor(
      () => eventsOf(t, session.id, "autonomy.stopped").find((e) => e.data.reason === "continuation_limit"),
      15000,
      "continuation limit stop",
    );
    await sleep(120);
    assert.equal(eventsOf(t, session.id, "continuation").length, 3, "at most 3 self-started steps");
    assert.equal(eventsOf(t, session.id, "turn.started").length, 4, "initial turn plus 3 continuations");
    assert.equal(gatesOf(t, session.id).length, 4);
    assert.equal(fs.existsSync(path.join(t.projectDir, "max-4.txt")), false, "a fourth self-started step does not start");
    assert.equal(stopped.data.remaining, "keep going");
    assert.match(String(stopped.data.text), /Stopped after 3 automatic steps\. Still left: keep going\./);
    const notices = eventsOf(t, session.id, "notice");
    assert.ok(notices.some((e) => /Still left: keep going/.test(String(e.data.text))));
  } finally {
    await t.close();
  }
});

test("continuation does not start when the next step needs a user decision or the goal is done", async () => {
  const t = await setup();
  try {
    const a = freshProject(t, "decision");
    const first = await t.engine.createSession(a.id);
    await t.engine.prompt(first.session.id, "/b56-continue-decision");
    const stopped = await waitFor(
      () => eventsOf(t, first.session.id, "autonomy.stopped").find((e) => e.data.reason === "needs_decision"),
      12000,
      "decision stop",
    );
    await sleep(100);
    assert.equal(eventsOf(t, first.session.id, "continuation").length, 0);
    assert.equal(eventsOf(t, first.session.id, "turn.started").length, 1);
    assert.equal(stopped.data.remaining, "choose which port to use");
    assert.match(String(stopped.data.text), /needs your decision/);

    const b = freshProject(t, "done");
    const second = await t.engine.createSession(b.id);
    await t.engine.prompt(second.session.id, "/b56-continue-done");
    await waitFor(() => gatesOf(t, second.session.id).length >= 1, 12000, "done gate");
    await sleep(180);
    assert.equal(eventsOf(t, second.session.id, "continuation").length, 0, "no continuation when goal is done");
    assert.equal(eventsOf(t, second.session.id, "turn.started").length, 1);
  } finally {
    await t.close();
  }
});

test("continuation after a one-way step is blocked in Ask and Auto and runs in Full access", async () => {
  const t = await setup();
  try {
    for (const mode of ["ask", "auto"] as const) {
      const p = freshProject(t, "oneway-" + mode);
      fs.writeFileSync(path.join(p.dir, "delete-me.txt"), "bye\n");
      const created = await t.engine.createSession(p.id);
      await t.engine.setConfig(created.session.id, "mode", mode);
      await t.engine.prompt(created.session.id, "/b56-continue-oneway");
      const req = await nextPending(t, created.session.id);
      assert.equal(req.doorClass, "one-way");
      await t.engine.resolvePermission(created.session.id, req.requestId, "allow_once");
      const stopped = await waitFor(
        () => eventsOf(t, created.session.id, "autonomy.stopped").find((e) => e.data.reason === "last_step_one_way"),
        12000,
        "one-way stop in " + mode,
      );
      await sleep(100);
      assert.equal(eventsOf(t, created.session.id, "continuation").length, 0, mode + " does not continue after one-way step");
      assert.equal(eventsOf(t, created.session.id, "turn.started").length, 1);
      assert.equal(stopped.data.remaining, "tidy the rest");
      assert.equal(fs.existsSync(path.join(p.dir, "cont-full.txt")), false);
    }

    const full = freshProject(t, "oneway-full");
    fs.writeFileSync(path.join(full.dir, "delete-me.txt"), "bye\n");
    const created = await t.engine.createSession(full.id);
    await t.engine.setConfig(created.session.id, "mode", "full-access");
    await t.engine.prompt(created.session.id, "/b56-continue-oneway");
    await waitFor(() => gatesOf(t, created.session.id).length >= 2, 12000, "full access continuation");
    await sleep(100);
    assert.equal(eventsOf(t, created.session.id, "continuation").length, 1);
    assert.equal(eventsOf(t, created.session.id, "permission.request").length, 0, "Full access runs one-way steps without cards");
    assert.equal(eventsOf(t, created.session.id, "turn.started").length, 2);
    assert.equal(fs.readFileSync(path.join(full.dir, "cont-full.txt"), "utf8"), "done\n");
  } finally {
    await t.close();
  }
});

test("a failed check recovers by itself and ends VERIFIED with output and exit in transcript and receipt", async () => {
  const t = await setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "/b56-repair-once");
    await waitFor(() => gatesOf(t, session.id).length >= 2, 15000, "repair turn");
    await sleep(150);
    const gates = gatesOf(t, session.id);
    const repairs = eventsOf(t, session.id, "repair");
    assert.equal(gates.length, 2, "initial failed turn plus one repair turn");
    assert.equal(repairs.length, 1);
    assert.equal(repairs[0].data.attempt, 1);
    assert.equal(repairs[0].data.max, 2);
    const failure = repairs[0].data.failure as { command: string; exitCode: number | null; outputTail: string };
    assert.equal(failure.command, "npm test");
    assert.equal(failure.exitCode, 1);
    assert.match(failure.outputTail, /✖ greeting/);
    assert.equal(eventsOf(t, session.id, "user.message").length, 1, "repair needs no new user message");
    assert.equal(eventsOf(t, session.id, "permission.request").length, 0, "Auto repairs reversible steps without clicks");
    assert.equal(gates[0].verdict, "CHECK_FAILED");
    assert.equal(gates[0].checks[0].exitCode, 1);
    assert.match(gates[0].checks[0].outputTail || "", /✖ greeting/);
    assert.match(gates[0].receiptText, /^check_output 0 .*%E2%9C%96%20greeting/m);
    assert.equal(gates[1].verdict, "VERIFIED");
    assert.equal(gates[1].checks[0].exitCode, 0);
    assert.equal(gates[1].edits[0].path, "fixed.txt");
    assert.equal(gates[1].edits[0].approval, "auto_approval");
    assert.match(gates[1].receiptText, /^step repair 1 2 \S+ npm test 1 .*%E2%9C%96%20greeting/m);
    assert.match(gates[1].receiptText, /^check_output 0 .*greeting/m);
    assert.equal(fs.readFileSync(path.join(t.projectDir, "fixed.txt"), "utf8"), "fixed\n");
  } finally {
    await t.close();
  }
});

test("after 2 failed repairs Stolos stops, names the real failure, and keeps proof failed", async () => {
  const t = await setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "/b56-repair-twice-fail");
    const stopped = await waitFor(
      () => eventsOf(t, session.id, "autonomy.stopped").find((e) => e.data.reason === "repair_limit"),
      20000,
      "repair limit stop",
    );
    await sleep(120);
    const gates = gatesOf(t, session.id);
    const repairs = eventsOf(t, session.id, "repair");
    assert.equal(repairs.length, 2, "exactly two repair attempts");
    assert.deepEqual(repairs.map((e) => e.data.attempt), [1, 2]);
    assert.equal(gates.length, 3, "initial turn plus two repair turns");
    assert.equal(gates[0].verdict, "CHECK_FAILED");
    assert.equal(gates[1].verdict, "FAILED");
    assert.equal(gates[2].verdict, "FAILED");
    assert.notEqual(gates[2].verdict, "VERIFIED");
    assert.match(gates[0].receiptText, /^check_output 0 .*greeting/m);
    assert.match(gates[1].receiptText, /^step repair 1 2 \S+ npm test 1 .*greeting/m);
    assert.match(gates[1].receiptText, /^check_output 0 .*attempt%201%20output/m);
    assert.match(gates[2].receiptText, /^step repair 2 2 \S+ npm test 1 .*attempt%201%20output/m);
    assert.match(gates[2].receiptText, /^check_output 0 .*attempt%202%20output/m);
    assert.equal(gates[2].checks[0].exitCode, 1);
    assert.match(gates[2].checks[0].outputTail || "", /✖ greeting/);
    assert.match(gates[2].checks[0].outputTail || "", /attempt 2 output/);
    const text = String(stopped.data.text);
    assert.match(text, /Stopped after 2 repair attempts\. Still failing: `npm test` \(exit 1\)\./);
    assert.match(text, /Failing output: ✖ greeting.*attempt 2 output/);
    assert.match(text, /Tried: attempt 1 edited attempt1\.txt; attempt 2 edited attempt2\.txt\./);
    const tried = stopped.data.tried as Array<{ attempt: number; edited: string[] }>;
    assert.equal(tried.length, 2);
    assert.deepEqual(tried[0].edited, ["attempt1.txt"]);
    assert.deepEqual(tried[1].edited, ["attempt2.txt"]);
    assert.ok(eventsOf(t, session.id, "notice").some((e) => /Stopped after 2 repair attempts/.test(String(e.data.text))));
  } finally {
    await t.close();
  }
});

test("repair refuses a test edit and refuses an unchanged re-run", async () => {
  const t = await setup();
  try {
    const a = freshProject(t, "test-edit");
    const first = await t.engine.createSession(a.id);
    await t.engine.prompt(first.session.id, "/b56-repair-test-edit");
    const editStop = await waitFor(
      () => eventsOf(t, first.session.id, "autonomy.stopped").find((e) => e.data.reason === "test_or_check_config_edit"),
      15000,
      "test edit guard stop",
    );
    await sleep(120);
    assert.equal(eventsOf(t, first.session.id, "repair").length, 1);
    const gates = gatesOf(t, first.session.id);
    assert.equal(gates.length, 2);
    assert.equal(gates[1].verdict, "NOT VERIFIED", "changing a test does not verify the repair");
    assert.match(gates[1].summary, /test or check configuration/i);
    assert.match(gates[1].receiptText, /^repair_guard test_or_check_config_edit:test\/value\.test\.js$/m);
    assert.match(gates[1].receiptText, /^step repair 1 2 /m);
    assert.match(String(editStop.data.text), /edited test or check configuration/);

    const b = freshProject(t, "unchanged");
    const second = await t.engine.createSession(b.id);
    await t.engine.prompt(second.session.id, "/b56-repair-unchanged");
    const rerunStop = await waitFor(
      () => eventsOf(t, second.session.id, "autonomy.stopped").find((e) => e.data.reason === "unchanged_rerun"),
      15000,
      "unchanged rerun guard stop",
    );
    await sleep(120);
    assert.equal(eventsOf(t, second.session.id, "repair").length, 1, "no second repair after an unchanged re-run");
    const rerunGates = gatesOf(t, second.session.id);
    assert.equal(rerunGates.length, 2);
    assert.equal(rerunGates[1].verdict, "NOT VERIFIED");
    assert.match(rerunGates[1].summary, /without a change/i);
    assert.match(rerunGates[1].receiptText, /^repair_guard unchanged_rerun$/m);
    assert.match(String(rerunStop.data.text), /run again without a change/);
  } finally {
    await t.close();
  }
});

test("Stop/cancel ends the chain of self-started steps", async () => {
  const t = await setup({ cancelGraceMs: 150 });
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "/b56-continue-slow");
    const cont = await waitFor(() => eventsOf(t, session.id, "continuation")[0], 12000, "continuation start");
    const contTurnId = String(cont.data.turnId);
    await waitFor(() => eventsOf(t, session.id, "turn.started").some((e) => e.data.turnId === contTurnId), 5000, "continuation turn start");
    assert.equal(t.engine.cancel(session.id).ok, true);
    await waitFor(
      () => eventsOf(t, session.id, "turn.ended").some((e) => e.data.turnId === contTurnId && e.data.stopReason === "cancelled"),
      5000,
      "cancelled continuation turn",
    );
    await sleep(250);
    assert.equal(eventsOf(t, session.id, "continuation").length, 1, "no further continuation after Stop");
    assert.equal(eventsOf(t, session.id, "turn.started").length, 2);
    assert.equal(t.store.getSession(session.id)?.status, "idle");
  } finally {
    await t.close();
  }
});

test("a fresh session in the same workspace does not inherit an approval grant; legacy sessions with no mode show Ask", async () => {
  const t = await setup();
  try {
    const p = freshProject(t, "fresh-session");
    const first = await t.engine.createSession(p.id);
    await t.engine.setConfig(first.session.id, "mode", "ask");
    await t.engine.prompt(first.session.id, "/fs-write");
    const firstReq = await nextPending(t, first.session.id);
    assert.equal(firstReq.doorClass, "reversible");
    assert.equal((await t.engine.resolvePermission(first.session.id, firstReq.requestId, "allow_always")).ok, true);
    const checkReq = await nextPending(t, first.session.id);
    assert.equal(checkReq.doorClass, "reversible");
    assert.equal((await t.engine.resolvePermission(first.session.id, checkReq.requestId, "allow_once")).ok, true);
    const firstGate = await waitFor(() => gatesOf(t, first.session.id)[0], 12000, "session A gate");
    assert.equal(firstGate.verdict, "VERIFIED");
    assert.equal(eventsOf(t, first.session.id, "permission.resolved").filter((e) => e.data.approval === "user_approval").length, 2);

    const second = await t.engine.createSession(p.id);
    await t.engine.setConfig(second.session.id, "mode", "ask");
    await t.engine.prompt(second.session.id, "/fs-write");
    const secondReq = await nextPending(t, second.session.id);
    assert.equal(secondReq.doorClass, "reversible", "the earlier session's allow-for-session write grant does not carry to a new session in the same workspace");
    assert.equal(eventsOf(t, second.session.id, "permission.request").length, 1);
    await t.engine.resolvePermission(second.session.id, secondReq.requestId, "reject_once");

    const legacyProject = freshProject(t, "legacy");
    const legacyCreated = await t.engine.createSession(legacyProject.id);
    t.store.updateSession(legacyCreated.session.id, { mode: undefined });
    assert.equal(t.store.getSession(legacyCreated.session.id)?.mode, undefined, "legacy record has no saved mode");
    t.resetEngine();
    await t.engine.attachSession(legacyCreated.session.id);
    assert.notEqual(t.store.getSession(legacyCreated.session.id)?.mode, "auto", "legacy session is not promoted to Auto");
    await t.engine.prompt(legacyCreated.session.id, "/fs-write");
    const legacyReq = await nextPending(t, legacyCreated.session.id);
    assert.equal(legacyReq.doorClass, "reversible", "legacy session with no saved mode asks like Ask");
    assert.equal(eventsOf(t, legacyCreated.session.id, "permission.request").length, 1);
    await t.engine.resolvePermission(legacyCreated.session.id, legacyReq.requestId, "reject_once");
  } finally {
    await t.close();
  }
});

test("repair is only accepted with a product edit and VERIFIED proof; a no-edit passing narrower check stops", async () => {
  const t = await setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "/b56-repair-noedit-pass");
    const stopped = await waitFor(
      () => eventsOf(t, session.id, "autonomy.stopped").find((e) => e.data.reason === "repair_unverified"),
      20000,
      "repair unverified stop",
    );
    await sleep(120);
    const gates = gatesOf(t, session.id);
    assert.equal(gates.length, 2, "initial turn plus one repair turn");
    assert.equal(gates[0].verdict, "CHECK_FAILED");
    assert.notEqual(gates[1].verdict, "VERIFIED", "a narrower passing check without a product edit is not a verified repair");
    assert.notEqual(gates[1].verdict, "DONE");
    assert.equal(gates[1].edits.length, 0);
    assert.match(String(stopped.data.text), /did not verify the check with a product edit/);
    assert.equal(eventsOf(t, session.id, "turn.started").length, 2, "no further repair attempt");
  } finally {
    await t.close();
  }
});

test("embedded chain checks are credited only for unmasked && chains after mutations", () => {
  assert.deepEqual(chainVerifyCommands("rm legacy/old.js && npm test"), ["npm test"]);
  assert.deepEqual(chainVerifyCommands("rm legacy/old.js && npm test && test ! -e legacy/old.js"), ["npm test"]);
  assert.deepEqual(chainVerifyCommands("cd . && npm test"), ["npm test"]);
  assert.deepEqual(chainVerifyCommands("npm test || true"), [], "|| masks a failed check");
  assert.deepEqual(chainVerifyCommands("npm test; echo done"), [], "; masks a failed check");
  assert.deepEqual(chainVerifyCommands("npm test | tee log"), [], "a pipe masks the check exit");
  assert.deepEqual(chainVerifyCommands("npm test && rm old.js"), [], "a check before a later mutation is not proof after the edit");
  assert.deepEqual(chainVerifyCommands("npm test > log"), [], "redirection is not a plain check chain");
  assert.deepEqual(chainVerifyCommands("npm test && echo done"), [], "unknown trailing commands are not trusted");
  assert.deepEqual(chainVerifyCommands("if npm test; then true; fi"), []);
  assert.deepEqual(chainVerifyCommands("npm test $(echo x)"), []);
});

test("repair guard covers common check configs and ignores shell probes as product edits", () => {
  for (const p of ["tsconfig.json", "web/tsconfig.app.json", "eslint.config.js", ".eslintrc.cjs", "vitest.config.ts", "playwright.config.ts", ".mocharc.json", "bunfig.toml", "setup.cfg", "Cargo.toml", "go.mod", "Makefile"]) {
    assert.equal(isTestOrCheckConfigPath(p), true, p + " is check configuration");
  }
  for (const p of ["src/app.ts", "src/slug.js", "README.md"]) {
    assert.equal(isTestOrCheckConfigPath(p), false, p + " is product code");
  }
  assert.equal(isProductEdit({ kind: "shell", command: "pwd", outcome: "ok" }), false);
  assert.equal(isProductEdit({ kind: "shell", command: "rm legacy/old.js", outcome: "ok" }), true);
  assert.equal(isProductEdit({ kind: "edit", path: "src/app.ts", outcome: "ok" }), true);
  assert.equal(isProductEdit({ kind: "edit", path: "src/app.ts", outcome: "failed" }), false);
  assert.equal(shellTouchesCheckConfig("sed -i s/a/b/ .eslintrc.js"), true);
  assert.equal(shellTouchesCheckConfig("sed -i s/a/b/ .mocharc.json"), true);
  assert.equal(shellTouchesCheckConfig("sed -i s/a/b/ vite.config.ts"), true);
  assert.equal(shellTouchesCheckConfig("sed -i s/a/b/ src/app.js"), false);
});

test("a NOT VERIFIED turn with no Next step does not emit a continuation stop notice", async () => {
  const t = await setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    await t.engine.prompt(session.id, "/contract-bad-patch");
    const gate = await waitFor(() => gatesOf(t, session.id)[0], 12000, "bad patch gate");
    assert.equal(gate.verdict, "NOT VERIFIED");
    await sleep(300);
    assert.equal(eventsOf(t, session.id, "autonomy.stopped").length, 0, "ordinary non-verified turns do not emit an autonomy stop");
    assert.equal(
      eventsOf(t, session.id, "notice").some((e) => /Stopped before the next step/.test(String(e.data.text))),
      false,
      "no spurious stop notice without a Next step",
    );
    assert.equal(eventsOf(t, session.id, "repair").length, 0, "a NOT VERIFIED contract result does not start a repair chain");
  } finally {
    await t.close();
  }
});

test("a failed check inside an approved one-way shell chain stays failed and is not softened", async () => {
  const t = await setup();
  try {
    const p = freshProject(t, "chain-fail");
    fs.mkdirSync(path.join(p.dir, "legacy"));
    fs.writeFileSync(path.join(p.dir, "legacy", "old.js"), "old\n");
    const { session } = await t.engine.createSession(p.id);
    await t.engine.prompt(session.id, "/b56-chain-fail");
    const req = await nextPending(t, session.id);
    await t.engine.resolvePermission(session.id, req.requestId, "allow_once");
    const gate = await waitFor(() => gatesOf(t, session.id)[0], 12000, "chain fail gate");
    assert.equal(gate.checks.length, 1);
    assert.equal(gate.checks[0].command, "npm test");
    assert.equal(gate.checks[0].exitCode, 1);
    assert.equal(gate.checks[0].passed, false);
    assert.notEqual(gate.verdict, "VERIFIED");
    assert.notEqual(gate.verdict, "DONE");
    assert.match(gate.checks[0].outputTail || "", /chain failure output/);
  } finally {
    await t.close();
  }
});

test("a check inside an approved one-way shell chain is recorded as a real check, not nothing to check", async () => {
  const t = await setup();
  try {
    const p = freshProject(t, "chain");
    fs.mkdirSync(path.join(p.dir, "legacy"));
    fs.writeFileSync(path.join(p.dir, "legacy", "old.js"), "old\n");
    const { session } = await t.engine.createSession(p.id);
    await t.engine.prompt(session.id, "/b56-chain-check");
    const req = await nextPending(t, session.id);
    assert.equal(req.doorClass, "one-way");
    assert.equal(req.doorReason, "Shell delete cannot be undone automatically and may target files outside the workspace.");
    await t.engine.resolvePermission(session.id, req.requestId, "allow_once");
    const gate = await waitFor(() => gatesOf(t, session.id)[0], 12000, "chain gate");
    assert.equal(gate.verdict, "VERIFIED", "the hidden npm test check verifies the chain");
    assert.notEqual(gate.verdict, "DONE");
    assert.equal(gate.checks.length, 1);
    assert.equal(gate.checks[0].command, "npm test");
    assert.equal(gate.checks[0].exitCode, 0);
    assert.equal(gate.checks[0].passed, true);
    assert.equal(gate.checks[0].approval, "user_approval");
    assert.equal(gate.checks[0].doorClass, "one-way");
    assert.match(gate.checks[0].doorReason || "", /approved one-way shell chain/);
    assert.match(gate.checks[0].outputTail || "", /pass 1/);
    assert.match(gate.receiptText, /^check \d+ pass 0 npm test$/m);
    assert.match(gate.receiptText, /^approval check 0 user_approval one-way Check%20ran%20inside/m);
    assert.ok(gate.edits.length === 1 && gate.edits[0].doorClass === "one-way");
  } finally {
    await t.close();
  }
});
