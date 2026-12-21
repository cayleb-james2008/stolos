import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { buildSystemPrompt } from "../src/method.ts";
import { recentProjectRuns, RECENT_MEMORY_MAX_CHARS, type ProjectMemoryStore } from "../src/project-memory.ts";
import type { FleetEvent, GateResult, SessionRec } from "../src/types.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

function session(id: string, projectId: string, updatedAt: number, title = "Run " + id): SessionRec {
  return { id, projectId, fxSessionId: null, title, createdAt: updatedAt - 1000, updatedAt, status: "idle", turns: 1 };
}

function gateEvent(sessionId: string, seq: number, at: number, verdict: GateResult["verdict"], command = "npm test"): FleetEvent {
  const result: GateResult = {
    verdict,
    source: "ts",
    summary: verdict === "VERIFIED" ? "Last check passed after the final edit: " + command : "No check ran after the last edit.",
    checks: [{ at, command, passed: verdict === "VERIFIED", exitCode: null }],
    edits: [{ at, path: "src/total.ts", kind: "edit" }],
    receiptText: "",
    at,
  };
  return { seq, at, sessionId, type: "gate", data: { result, turnId: "turn_" + sessionId } };
}

function memoryStore(
  sessions: SessionRec[],
  events: Record<string, FleetEvent[]>,
): ProjectMemoryStore {
  return {
    listSessions(projectId?: string) {
      return sessions.filter((s) => !projectId || s.projectId === projectId);
    },
    readCompactedEvents(sessionId: string) {
      return events[sessionId] || [];
    },
  };
}

test("recentProjectRuns summarizes the prompt, proof, edits and checks from recent runs", () => {
  const at = Date.UTC(2026, 11, 21, 0, 29);
  const store = memoryStore(
    [session("ses_prev", "prj_a", at, "Update Bulk Discount")],
    {
      ses_prev: [
        { seq: 1, at: at - 5000, sessionId: "ses_prev", type: "user.message", data: { text: "Change the bulk discount\nfrom 10% to 15%." } },
        gateEvent("ses_prev", 2, at, "VERIFIED"),
      ],
    },
  );
  const text = recentProjectRuns(store, "prj_a", { excludeSessionId: "ses_new" });
  assert.equal(
    text,
    '- 2026-12-21 00:29 UTC | Update Bulk Discount | Asked: "Change the bulk discount from 10% to 15%." | Proof: VERIFIED — Last check passed after the final edit: npm test | Edits: src/total.ts | Checks: npm test (pass)',
  );
  assert.equal(text.includes("\n"), false, "one row per run, flattened to one line");
});

test("recentProjectRuns excludes the current session and other projects, and caps rows and characters", () => {
  const base = Date.UTC(2026, 11, 21, 1, 0);
  const sessions = [
    session("ses_new", "prj_a", base + 5000, "Current"),
    session("ses_a", "prj_a", base + 4000, "A"),
    session("ses_b", "prj_a", base + 3000, "B"),
    session("ses_c", "prj_a", base + 2000, "C"),
    session("ses_other", "prj_b", base + 6000, "Other project"),
  ];
  const events: Record<string, FleetEvent[]> = {};
  for (const s of sessions) {
    events[s.id] = [
      { seq: 1, at: base, sessionId: s.id, type: "user.message", data: { text: "Prompt for " + s.id + " ".repeat(80) + "x".repeat(500) } },
      gateEvent(s.id, 2, base, "NEEDS_CHECK", "node --test " + "long-command-".repeat(30)),
    ];
  }
  const store = memoryStore(sessions, events);
  const rows = recentProjectRuns(store, "prj_a", { excludeSessionId: "ses_new", maxRows: 2 });
  const lines = rows.split("\n");
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes("Prompt for ses_a"), "newest non-current run first");
  assert.ok(lines[1].includes("Prompt for ses_b"));
  assert.equal(rows.includes("Prompt for ses_c"), false, "third run capped");
  assert.equal(rows.includes("Other project"), false, "other project excluded");
  assert.equal(rows.includes("Current"), false, "current session excluded");
  assert.ok(lines.every((line) => line.length <= 600), "long fields are clipped");

  const small = recentProjectRuns(store, "prj_a", { excludeSessionId: "ses_new", maxRows: 3, maxChars: 120 });
  assert.ok(small.length <= 120, "character budget is a hard cap");
  assert.ok(small.startsWith("- "));
  assert.equal(recentProjectRuns(store, "prj_missing"), "");
});

test("recentProjectRuns returns empty text for sessions with no recorded turns and skips read errors", () => {
  const store = memoryStore([session("ses_empty", "prj_a", 1000), session("ses_bad", "prj_a", 2000)], {});
  store.readCompactedEvents = (id: string) => {
    if (id === "ses_bad") throw new Error("unreadable log");
    return [];
  };
  assert.equal(recentProjectRuns(store, "prj_a"), "");
});

test("buildSystemPrompt includes recent runs only when present", () => {
  const prompt = buildSystemPrompt("Stolos", "/work/stolos", {
    env: {},
    home: "/nonexistent-home",
    recentRuns: '- 2026-12-21 00:29 UTC | Update | Asked: "Change discount" | Proof: VERIFIED — npm test passed | Edits: src/total.ts | Checks: npm test (pass)',
  });
  assert.match(prompt, /# Recent runs in this project \(from Stolos run history\)/);
  assert.match(prompt, /Use these recorded facts about earlier runs to answer follow-ups/);
  assert.match(prompt, /Change discount/);
  const plain = buildSystemPrompt("Stolos", "/work/stolos", { env: {}, home: "/nonexistent-home" });
  assert.doesNotMatch(plain, /# Recent runs in this project/);
});

test("a new session sends prior run memory to fx but never its own session", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-project-memory-"));
  const projectDir = path.join(dir, "project");
  const prompts = path.join(dir, "prompts.jsonl");
  fs.mkdirSync(projectDir, { recursive: true });
  const store = new Store(path.join(dir, "data"));
  store.load();
  const project = store.addProject(projectDir);
  const at = Date.UTC(2026, 11, 21, 0, 29);
  store.addSession(session("ses_prev", project.id, at, "Update discount"));
  store.appendEvent({ seq: 1, at: at - 2000, sessionId: "ses_prev", type: "user.message", data: { text: "Change discount to 15%" } });
  store.appendEvent(gateEvent("ses_prev", 2, at, "VERIFIED", "npm test"));
  const prevPrompt = process.env.FAKE_FX_PROMPT_FILE;
  process.env.FAKE_FX_PROMPT_FILE = prompts;
  const engine = new Engine({ store, fxPath: FAKE_FX });
  try {
    const { session: fresh } = await engine.createSession(project.id);
    const blocks = JSON.parse(fs.readFileSync(prompts, "utf8").trim()) as Array<{ type: string; text?: string }>;
    const text = blocks.map((b) => b.text || "").join("\n");
    assert.match(text, /# Recent runs in this project \(from Stolos run history\)/);
    assert.match(text, /Change discount to 15%/);
    assert.match(text, /Proof: VERIFIED — Last check passed after the final edit: npm test/);
    assert.match(text, /Edits: src\/total\.ts/);
    assert.equal(text.includes(fresh.id), false, "fresh session is excluded from its own memory");
    assert.ok(recentProjectRuns(store, project.id, { excludeSessionId: fresh.id }).length <= RECENT_MEMORY_MAX_CHARS);
  } finally {
    if (prevPrompt === undefined) delete process.env.FAKE_FX_PROMPT_FILE;
    else process.env.FAKE_FX_PROMPT_FILE = prevPrompt;
    engine.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
