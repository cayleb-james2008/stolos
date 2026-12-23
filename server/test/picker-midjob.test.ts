// Mid-job search by the agent and picking again when a long run is summed up: same picker, same log.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearSourceCache, pickForMessage } from "../src/picker-sources.ts";
import { clearIndexCache } from "../src/picker.ts";
import { keptForSession, searchForRun, type PickHost } from "../src/picker-search.ts";
import { logEnded, logOffered, logOpened } from "../src/picker-log.ts";
import { ownTools, type DoorTools } from "../src/run/door.ts";
import { handover } from "../src/run/handover.ts";
import type { FleetEvent } from "../src/types.ts";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-picker-midjob-")));
const home = path.join(root, "home");
const project = path.join(home, "Work", "shop");
const vault = path.join(home, "Work", "vault");
const before = { HOME: process.env.HOME, FLEET_IDE_FLEET_REPO: process.env.FLEET_IDE_FLEET_REPO };
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const rowsOf = (dir: string) =>
  fs.existsSync(path.join(dir, "picker.jsonl"))
    ? fs.readFileSync(path.join(dir, "picker.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];

beforeEach(() => {
  process.env.HOME = home;
  process.env.FLEET_IDE_FLEET_REPO = path.join(root, "no-fleet");
  for (const dir of ["home", "no-fleet"]) fs.rmSync(path.join(root, dir), { recursive: true, force: true });
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(vault, { recursive: true });
  clearSourceCache();
  clearIndexCache();
});
after(() => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

function setup() {
  const dir = path.join(root, "data");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const skillFile = path.join(home, ".agents", "skills", "tdd", "SKILL.md");
  write(skillFile, "---\nname: tdd\ndescription: Build first\n---\nSecret body phrase: reverse the polarity of the flux capacitor.\n");
  write(path.join(vault, "projects", "shop.md"), "---\nname: Shop\n---\n# Shop\nSells hats and coats.\n");
  write(path.join(vault, "lessons.md"), "# Top lessons\n\n- [2x, 2026-01-01] Never commit a wallet key.\n");
  const store = {
    dir,
    getVaultPath: () => vault,
    listSessions: () => [{ id: "ses_old", projectId: "p1", fxSessionId: null, title: "Green checkout", createdAt: 1, updatedAt: 2, status: "idle" as const, turns: 1 }],
    readCompactedEvents: () => [{ seq: 1, at: 1, type: "user.message" as const, data: { text: "make the checkout button green" } }],
    readEvents: () => [{ seq: 1, at: 1, type: "user.message" as const, data: { text: "make the checkout button green" } }],
  };
  const host: PickHost = {
    store,
    learned: { textFor: () => ["Look before you change a file."] },
    servers: { cached: () => [] },
    project,
    projectId: "p1",
    sessionId: "ses_now",
    turnId: "turn_1",
    excludeSessionId: "ses_now",
  };
  return { dir, host, store, skillFile };
}

test("mid-job search finds a skill body, a note, a lesson and a past run, and logs it like an offer", () => {
  const { dir, host, skillFile } = setup();
  const skill = searchForRun("reverse the polarity of the flux capacitor", host);
  assert.match(skill, /\[skill\] tdd/);
  assert.ok(skill.includes(skillFile), "the path to the skill text is given");
  const note = searchForRun("what are the hats in the shop note", host);
  assert.match(note, /\[note\] Shop/);
  const lesson = searchForRun("wallet key lesson", host);
  assert.match(lesson, /\[lesson\]/);
  const run = searchForRun("what did the green checkout run change", host);
  assert.match(run, /\[run\] Green checkout \(run ses_old\)/);
  const none = searchForRun("yes continue", host);
  assert.match(none, /Nothing .* fits that/);
  assert.match(searchForRun("   ", host), /Give a few words/);
  const broken = { ...host, store: { ...host.store!, getVaultPath: () => { throw new Error("vault gone"); } } };
  assert.match(searchForRun("hats", broken), /not possible right now/);

  const rows = rowsOf(dir);
  const searches = rows.filter((r) => r.t === "offered" && r.stage === "search");
  assert.ok(searches.length >= 5);
  assert.equal(searches[0].offered[0].kind, "skill");
  assert.equal(typeof searches[0].ms, "number");
  assert.equal(searches[0].message, "reverse the polarity of the flux capacitor");
  assert.equal(fs.existsSync(path.join(dir, "picker.jsonl")), true);

  // What a search offered is logged opened when a tool call touches it, and the turn still ends the same way.
  logOpened(dir, "ses_now", { name: "read_file", rawInput: { path: skillFile } });
  logEnded(dir, { sessionId: "ses_now", turnId: "turn_1", word: "VERIFIED", line: "Done." });
  const after = rowsOf(dir);
  assert.ok(after.some((r) => r.t === "opened" && r.id === "skill:tdd" && r.how === "tool input"));
  assert.equal(after.at(-1).t, "ended");
  assert.equal(after.at(-1).word, "VERIFIED");
});

test("the agent tool carries search only when it is there, and cleans the query", async () => {
  const seen: string[] = [];
  const base = {
    check: async () => "",
    runOutside: async () => "",
    askHim: async () => "",
    plan: () => {},
  } satisfies DoorTools;
  const withSearch = ownTools({ ...base, search: (q) => (seen.push(q), "found") });
  assert.ok((withSearch.tools as Array<{ name: string }>).some((t) => t.name === "search"));
  const hidden = ownTools(base);
  assert.ok(!(hidden.tools as Array<{ name: string }>).some((t) => t.name === "search"));
  const res = await withSearch.call("search", { query: "  past   run  " }, new AbortController().signal);
  assert.equal((res.content[0] as { text: string }).text, "found");
  assert.deepEqual(seen, ["past   run"]);
  const noQuery = await withSearch.call("search", { query: "   " }, new AbortController().signal);
  assert.equal(noQuery.isError, true);
});

test("a long run's summary picks the fitting thing again and keeps it past the length cut", () => {
  const { dir, host, store } = setup();
  fs.rmSync(path.join(dir, "picker.jsonl"), { force: true });
  let seq = 0;
  const ev = (type: string, data: Record<string, unknown>) => ({ seq: ++seq, at: 0, type, sessionId: "ses_now", data }) as unknown as FleetEvent;
  const turns: FleetEvent[] = [];
  for (let n = 0; n < 14; n++) {
    const text = n === 13 ? "reverse the polarity of the flux capacitor and build it" : "Older work " + n;
    turns.push(ev("user.message", { text }), ev("message.delta", { role: "agent", messageId: "m" + n, text: "y".repeat(3000) }));
  }
  // A short answer after the request does not replace it.
  turns.push(ev("user.message", { text: "yes continue" }));
  const kept = keptForSession(turns, { ...host, turnId: "" });
  assert.match(kept, /STILL FITS THIS RUN/);
  assert.match(kept, /\[skill\] tdd/);
  assert.match(kept, /flux capacitor/);

  const summary = handover(turns, kept)!;
  assert.match(summary, /earlier requests are left out/);
  assert.match(summary, /STILL FITS THIS RUN/);
  assert.ok(summary.includes(kept), "the picked lines are at the end, outside the length cut");
  assert.ok(!summary.includes("Older work 0"), "the oldest request itself is still left out");

  const rows = rowsOf(dir);
  const pickRow = rows.find((r) => r.t === "offered" && r.stage === "summary");
  assert.ok(pickRow);
  assert.equal(pickRow.offered[0].id, "skill:tdd");
  assert.equal(pickRow.turnId, "");

  // A summary picked before the message keeps its items for opened logging in the message's turn.
  const msg = pickForMessage("what are the hats in the shop note", { project, vault, store, projectId: "p1", excludeSessionId: "ses_now", fresh: true });
  assert.equal(msg.items[0]?.id, "note:shop");
  logOffered(dir, { sessionId: "ses_now", turnId: "turn_2", projectId: "p1", message: "what are the hats in the shop note", offered: msg });
  logOpened(dir, "ses_now", { name: "read_file", rawInput: { path: path.join(vault, "projects", "shop.md") } });
  const skillPath = path.join(home, ".agents", "skills", "tdd", "SKILL.md");
  logOpened(dir, "ses_now", { name: "read_file", rawInput: { path: skillPath } });
  const opened = rowsOf(dir).filter((r) => r.t === "opened");
  assert.ok(opened.some((r) => r.id === "skill:tdd" && r.how === "tool input"));
  assert.ok(opened.some((r) => r.id === "note:shop"));
});
