import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import type { FleetEvent } from "../src/types.ts";
import {
  LESSON_INDEX_MAX_LINES,
  LESSON_INDEX_MAX_LINE_CHARS,
  acceptLesson,
  getLesson,
  listLessons,
  readLessonFile,
  recordCandidates,
  rejectLesson,
  writeLessonFile,
  type LessonCandidate,
} from "../src/lessons.ts";
import {
  buildRetroCandidates,
  captureSessionLessons,
  filterTraceableCandidates,
  recordManualRetro,
} from "../src/lessons-retro.ts";
import { readVaultMemory } from "../src/method.ts";

function temp(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function setup(): { store: Store; vault: string; cleanup: () => void } {
  const root = temp("fleet-lessons-");
  const vault = path.join(root, "vault");
  fs.mkdirSync(vault);
  const store = new Store(path.join(root, "data"));
  store.load();
  store.setVaultPath(vault);
  return {
    store,
    vault,
    cleanup: () => {
      store.saveNow();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

function event(seq: number, type: string, data: Record<string, unknown>): FleetEvent {
  return { seq, at: 1000 + seq, sessionId: "ses_a", type, data };
}

function candidate(key: string, sessionId = "ses_a", turnId = "turn_1", kind: LessonCandidate["kind"] = "mechanical"): LessonCandidate {
  return {
    key,
    summary: "A lesson " + key,
    body: "Full body for " + key,
    kind,
    scope: "checks",
    evidence: [{ session_id: sessionId, turn_id: turnId, proof: "FAILED: check failed", receipt: "check 1 fail 1 node --test" }],
  };
}

test("evidence-or-drop: candidates without a traceable session turn or real evidence fields are dropped", () => {
  const events: FleetEvent[] = [
    event(1, "turn.started", { turnId: "turn_1" }),
    event(2, "turn.ended", { turnId: "turn_1", stopReason: "end_turn" }),
    event(3, "gate", {
      turnId: "turn_1",
      result: { verdict: "FAILED", summary: "last check failed", receiptText: "check 1 fail 1 node --test\nedit 1 fail.txt -" },
    }),
  ];
  const built = buildRetroCandidates("ses_a", events);
  assert.equal(built.length, 1);
  assert.equal(built[0].key, "gate-failed");
  assert.equal(built[0].evidence[0].session_id, "ses_a");
  assert.equal(built[0].evidence[0].turn_id, "turn_1");
  assert.equal(built[0].evidence[0].proof, "FAILED: last check failed");
  assert.match(built[0].evidence[0].receipt || "", /node --test/);

  const invalid: LessonCandidate[] = [
    { ...candidate("missing-evidence"), evidence: [] },
    { ...candidate("wrong-session"), evidence: [{ session_id: "ses_other", turn_id: "turn_1" }] },
    { ...candidate("fake-turn"), evidence: [{ session_id: "ses_a", turn_id: "turn_missing" }] },
    { ...candidate("fake-proof"), evidence: [{ session_id: "ses_a", turn_id: "turn_1", proof: "VERIFIED: invented" }] },
    { ...candidate("fake-receipt"), evidence: [{ session_id: "ses_a", turn_id: "turn_1", receipt: "invented receipt" }] },
  ];
  const kept = filterTraceableCandidates("ses_a", events, invalid);
  assert.deepEqual(kept, [], "every untraceable candidate is dropped");
  assert.equal(filterTraceableCandidates("ses_a", events, [candidate("ok")]).length, 0, "a candidate whose proof does not match the gate is dropped");

  const bareTurn: FleetEvent[] = [
    event(1, "turn.started", { turnId: "turn_only" }),
    event(2, "turn.ended", { turnId: "turn_only", stopReason: "end_turn" }),
  ];
  const bare = filterTraceableCandidates("ses_a", bareTurn, [{
    key: "bare",
    summary: "Turn-only evidence is valid when no gate exists",
    body: "body",
    kind: "judgement",
    scope: "runtime",
    evidence: [{ session_id: "ses_a", turn_id: "turn_only" }],
  }]);
  assert.equal(bare.length, 1, "a real turn with no gate/check still gives traceable evidence");

  const toolEvents: FleetEvent[] = [
    event(1, "turn.started", { turnId: "turn_tool" }),
    event(2, "tool.update", { tool: { toolCallId: "tc1", rawInput: { path: "src/foo.ts", line: 7 } } }),
    event(3, "turn.ended", { turnId: "turn_tool", stopReason: "end_turn" }),
  ];
  const fileCandidate = (file: string): LessonCandidate => ({
    key: "file",
    summary: "File evidence",
    body: "body",
    kind: "mechanical",
    scope: "tools",
    evidence: [{ session_id: "ses_a", turn_id: "turn_tool", file }],
  });
  assert.equal(filterTraceableCandidates("ses_a", toolEvents, [fileCandidate("src/foo.ts:7")]).length, 1, "exact file:line evidence is kept");
  assert.equal(filterTraceableCandidates("ses_a", toolEvents, [fileCandidate("src/foo.ts:1")]).length, 0, "a fabricated file line is dropped");
  assert.equal(filterTraceableCandidates("ses_a", toolEvents, [fileCandidate("src/other.ts:7")]).length, 0, "a fabricated file path is dropped");
});

test("two-session promotion proposes a check or rule only at 2+ separate sessions and never auto-installs", () => {
  const { store, vault, cleanup } = setup();
  try {
    recordCandidates(store, "ses_a", [candidate("gate-failed", "ses_a", "turn_1")]);
    recordCandidates(store, "ses_a", [candidate("gate-failed", "ses_a", "turn_2")]);
    let rec = listLessons(store, { status: "proposed" })[0];
    assert.deepEqual(rec.seen_in, ["ses_a"], "repeated in one session stays one session");
    assert.equal(rec.promotion, undefined, "one session does not promote");
    assert.equal(rec.status, "proposed");

    recordCandidates(store, "ses_b", [candidate("gate-failed", "ses_b", "turn_1")]);
    rec = listLessons(store, { status: "proposed" })[0];
    assert.deepEqual([...rec.seen_in].sort(), ["ses_a", "ses_b"]);
    assert.ok(rec.promotion, "second separate session creates a proposal");
    assert.equal(rec.promotion?.kind, "check");
    assert.match(rec.promotion?.target || "", /regression check/i);
    assert.match(rec.promotion?.why || "", /2 separate sessions/);
    assert.equal(rec.status, "proposed", "promotion never auto-accepts");
    assert.equal(getLesson(store, rec.id).status, "proposed");

    const judgement = candidate("permission-denied", "ses_a", "turn_1", "judgement");
    judgement.summary = "When an approval is denied, stop that action and ask the user how to proceed.";
    recordCandidates(store, "ses_a", [judgement]);
    recordCandidates(store, "ses_b", [candidate("permission-denied", "ses_b", "turn_1", "judgement")]);
    const judged = listLessons(store, { status: "proposed" }).find((l) => l.key === "permission-denied")!;
    assert.equal(judged.promotion?.kind, "policy");
    assert.equal(judged.status, "proposed");

    assert.equal(fs.existsSync(path.join(vault, "lessons.index.md")), true);
    assert.equal(fs.readFileSync(path.join(vault, "lessons.index.md"), "utf8"), "", "no accepted proposal installed an index line");
    const files = fs.readdirSync(vault).sort();
    assert.deepEqual(files, ["lessons.index.md", "lessons.json"], "promotion installs no check or policy file");
  } finally {
    cleanup();
  }
});

test("a second-session promotion returns an accepted lesson to Proposed and updates the index", () => {
  const { store, vault, cleanup } = setup();
  try {
    recordCandidates(store, "ses_a", [candidate("gate-failed", "ses_a", "turn_1")]);
    const rec = listLessons(store, { status: "proposed" })[0];
    acceptLesson(store, rec.id);
    assert.equal(fs.existsSync(path.join(vault, "lessons.index.md")), true);
    assert.ok(fs.readFileSync(path.join(vault, "lessons.index.md"), "utf8").includes(rec.id));

    recordCandidates(store, "ses_b", [candidate("gate-failed", "ses_b", "turn_1")]);
    const proposed = listLessons(store, { status: "proposed" });
    assert.equal(proposed.length, 1, "new check/policy proposal appears in default Proposed inbox");
    assert.equal(proposed[0].id, rec.id);
    assert.ok(proposed[0].promotion, "promotion is attached");
    assert.equal(proposed[0].status, "proposed");
    assert.match(proposed[0].promotion?.why || "", /2 separate sessions/);
    assert.equal(fs.readFileSync(path.join(vault, "lessons.index.md"), "utf8"), "", "accepted index line stays out until review accepts the proposal");

    acceptLesson(store, rec.id);
    assert.ok(fs.readFileSync(path.join(vault, "lessons.index.md"), "utf8").includes(rec.id));
    recordCandidates(store, "ses_c", [candidate("gate-failed", "ses_c", "turn_1")]);
    const afterThird = getLesson(store, rec.id);
    assert.match(afterThird.promotion?.why || "", /3 separate sessions/, "promotion why refreshes as sessions accumulate");
    assert.equal(afterThird.status, "accepted");
  } finally {
    cleanup();
  }
});

test("real permission rejection produces a proposal with exact file:line evidence", () => {
  const events: FleetEvent[] = [
    event(1, "turn.started", { turnId: "turn_perm" }),
    event(2, "permission.request", {
      requestId: "perm1",
      tool: { toolCallId: "tc1", title: "Edit foo.ts", rawInput: { path: "src/foo.ts", line: 7 } },
      options: [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ],
    }),
    event(3, "permission.resolved", { requestId: "perm1", optionId: "reject_once", cancelled: true }),
    event(4, "turn.ended", { turnId: "turn_perm", stopReason: "end_turn" }),
  ];
  const built = buildRetroCandidates("ses_a", events);
  const denied = built.find((c) => c.key === "permission-denied");
  assert.ok(denied, "rejected permission request creates a candidate");
  assert.equal(denied.evidence[0].turn_id, "turn_perm");
  assert.equal(denied.evidence[0].file, "src/foo.ts:7");
  assert.equal(filterTraceableCandidates("ses_a", events, built).some((c) => c.key === "permission-denied"), true);
});

test("index cap is enforced at 50 lines and a 51st accept fails clearly without changing status or index", () => {
  const { store, vault, cleanup } = setup();
  try {
    recordCandidates(store, "ses_a", Array.from({ length: 50 }, (_, i) => candidate("cap-" + i)));
    const proposed = listLessons(store, { status: "proposed" });
    assert.equal(proposed.length, 50);
    for (const rec of proposed) acceptLesson(store, rec.id);
    const index = fs.readFileSync(path.join(vault, "lessons.index.md"), "utf8");
    const lines = index.trimEnd().split("\n");
    assert.equal(lines.length, LESSON_INDEX_MAX_LINES);
    for (const line of lines) assert.ok(line.length <= LESSON_INDEX_MAX_LINE_CHARS, "index line fits the stated budget: " + line.length);

    recordCandidates(store, "ses_a", [candidate("cap-51")]);
    const extra = listLessons(store, { status: "proposed" }).find((l) => l.key === "cap-51")!;
    assert.throws(
      () => acceptLesson(store, extra.id),
      (err: Error & { status?: number }) => err.status === 409 && /50-line cap/.test(err.message),
    );
    assert.equal(getLesson(store, extra.id).status, "proposed", "failed accept leaves the 51st proposed");
    assert.equal(fs.readFileSync(path.join(vault, "lessons.index.md"), "utf8"), index, "failed accept leaves the index unchanged");
    assert.throws(
      () => writeLessonFile(vault, { version: 1, lessons: Array.from({ length: 51 }, (_, i) => ({ ...getLesson(store, proposed[0].id), id: "lsn_" + i, status: "accepted" as const })) }),
      (err: Error & { status?: number }) => err.status === 409 && /50-line cap/.test(err.message),
    );
  } finally {
    cleanup();
  }
});

test("accept and reject change status and update the index; reject requires a short reason", () => {
  const { store, vault, cleanup } = setup();
  try {
    recordCandidates(store, "ses_a", [candidate("keep"), candidate("drop")]);
    const all = listLessons(store, { status: "proposed" });
    const keep = all.find((l) => l.key === "keep")!;
    const drop = all.find((l) => l.key === "drop")!;
    assert.equal(getLesson(store, keep.id).status, "proposed");
    assert.equal("body" in keep, false, "list returns metadata without full bodies");
    assert.equal(getLesson(store, keep.id).body, "Full body for keep");

    acceptLesson(store, keep.id);
    assert.equal(getLesson(store, keep.id).status, "accepted");
    const index = fs.readFileSync(path.join(vault, "lessons.index.md"), "utf8");
    assert.equal(index.trimEnd().split("\n").length, 1);
    assert.ok(index.includes(keep.id));
    assert.ok(index.includes("A lesson keep"));

    assert.throws(() => rejectLesson(store, drop.id, "   "), (err: Error & { status?: number }) => err.status === 400 && /reason is required/.test(err.message));
    const rejected = rejectLesson(store, drop.id, "Only a one-off workspace issue");
    assert.equal(rejected.status, "rejected");
    assert.equal(rejected.reject_reason, "Only a one-off workspace issue");
    assert.equal(getLesson(store, drop.id).status, "rejected");
    assert.equal(fs.readFileSync(path.join(vault, "lessons.index.md"), "utf8"), index, "rejecting does not change accepted index");
    assert.equal(listLessons(store, { status: "accepted" }).length, 1);
    assert.equal(listLessons(store, { status: "rejected" }).length, 1);
  } finally {
    cleanup();
  }
});

test("missing or corrupt vault path gives a clear error and no partial write", () => {
  const root = temp("fleet-lessons-bad-");
  const store = new Store(path.join(root, "data"));
  store.load();
  try {
    const fresh = new Store(path.join(root, "data-fresh"));
    fresh.load();
    assert.deepEqual(listLessons(fresh, { home: path.join(root, "nohome"), env: {} }), [], "a missing default vault shows an empty inbox");
    fresh.saveNow();
    store.setVaultPath(path.join(root, "missing-vault"));
    assert.throws(
      () => listLessons(store),
      (err: Error & { status?: number }) => err.status === 400 && /does not exist|is not a folder/.test(err.message),
    );
    assert.equal(fs.existsSync(path.join(root, "missing-vault")), false, "missing vault is not created");

    const vault = path.join(root, "vault");
    fs.mkdirSync(vault);
    const broken = "{this is not json\n";
    const sentinel = "- [mechanical] lsn_old: original index\n";
    fs.writeFileSync(path.join(vault, "lessons.json"), broken);
    fs.writeFileSync(path.join(vault, "lessons.index.md"), sentinel);
    store.setVaultPath(vault);
    assert.throws(
      () => listLessons(store),
      (err: Error & { status?: number }) => err.status === 400 && /Lesson store is corrupt/.test(err.message),
    );
    assert.throws(
      () => recordCandidates(store, "ses_a", [candidate("corrupt-test")]),
      (err: Error & { status?: number }) => err.status === 400 && /Lesson store is corrupt/.test(err.message),
    );
    assert.equal(fs.readFileSync(path.join(vault, "lessons.json"), "utf8"), broken, "corrupt lessons.json is left byte-for-byte");
    assert.equal(fs.readFileSync(path.join(vault, "lessons.index.md"), "utf8"), sentinel, "index is not partially overwritten");
    assert.deepEqual(fs.readdirSync(vault).sort(), ["lessons.index.md", "lessons.json"], "no temp files remain");
  } finally {
    store.saveNow();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("existing prose lessons.md still loads and is not rewritten by structured lessons", () => {
  const { store, vault, cleanup } = setup();
  try {
    const prose = "# Top lessons\n\n- [2x, 2026-12-18] Keep the prose line.\n- [1x] Another hand-edited line.\n";
    fs.writeFileSync(path.join(vault, "lessons.md"), prose);
    const before = readVaultMemory({ vaultPath: vault, env: {} });
    assert.match(before.lessons, /Keep the prose line/);
    assert.match(before.lessons, /Another hand-edited line/);
    assert.equal(before.lessonsIndex, "");

    recordCandidates(store, "ses_a", [candidate("new-structured")]);
    const rec = listLessons(store, { status: "proposed" })[0];
    acceptLesson(store, rec.id);
    assert.equal(fs.readFileSync(path.join(vault, "lessons.md"), "utf8"), prose, "lessons.md is never rewritten");
    const after = readVaultMemory({ vaultPath: vault, env: {} });
    assert.match(after.lessons, /Keep the prose line/, "legacy prose still loads");
    assert.match(after.lessonsIndex, new RegExp(rec.id), "accepted index also loads at session start");
    assert.equal(after.bytes, after.decisions.length + after.lessons.length + after.lessonsIndex.length);
    const file = readLessonFile(vault);
    assert.equal(file.lessons.length, 1);
  } finally {
    cleanup();
  }
});

test("automatic capture records proposals from real events and manual retro drops a session with no turn", () => {
  const { store, cleanup } = setup();
  try {
    store.addProject("/tmp");
    store.addSession({
      id: "ses_capture",
      projectId: "prj_x",
      fxSessionId: "fx",
      title: "Capture",
      createdAt: 1,
      updatedAt: 1,
      status: "idle",
      turns: 2,
    });
    for (const ev of [
      event(1, "turn.started", { turnId: "t1" }),
      event(2, "turn.ended", { turnId: "t1", stopReason: "end_turn" }),
      event(3, "gate", { turnId: "t1", result: { verdict: "FAILED", summary: "check failed", receiptText: "check 1 fail 1 node --test" } }),
      event(4, "turn.started", { turnId: "t2" }),
      event(5, "notice", { text: "Unknown ACP session/update variant \"future\" was ignored.", tone: "warn" }),
      event(6, "turn.ended", { turnId: "t2", stopReason: "end_turn" }),
      event(7, "gate", { turnId: "t2", result: { verdict: "NO_CHANGES", summary: "No file changes to verify.", receiptText: "no changes" } }),
    ]) {
      store.appendEvent({ ...ev, sessionId: "ses_capture" });
    }
    const res = captureSessionLessons(store, "ses_capture");
    assert.equal(res.proposed, 2);
    const proposed = listLessons(store, { status: "proposed" });
    assert.deepEqual(proposed.map((l) => l.id).length, 2);
    assert.ok(proposed.every((l) => l.evidence.length > 0 && l.evidence[0].session_id === "ses_capture" && l.evidence[0].turn_id));
    assert.ok(proposed.every((l) => l.evidence[0].proof && l.evidence[0].receipt));

    const empty = recordManualRetro(store, "ses_no_turn", "This cannot be traced.");
    assert.equal(empty.ok, false);
    assert.match(empty.output, /no traceable turn/);
  } finally {
    cleanup();
  }
});
