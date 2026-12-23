// The picker: words plus meaning, Fleet's patterns as a hint, three at most or nothing, and a real log.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pick, pickerNote, type Candidate } from "../src/picker.ts";
import { clearSourceCache, fleetHints, pickForMessage } from "../src/picker-sources.ts";
import { skillAccess } from "../src/run/skills.ts";
import { logEnded, logOffered, logOpened } from "../src/picker-log.ts";
import { messageBlocks } from "../src/run/message.ts";
import type { Agent } from "../src/run/agent.ts";
import type { Shared } from "../src/run/shared.ts";
import type { SessionRec } from "../src/types.ts";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-picker-")));
const home = path.join(root, "home");
const project = path.join(home, "Work", "shop");
const vault = path.join(home, "Work", "vault");
const before = { HOME: process.env.HOME, FLEET_IDE_FLEET_REPO: process.env.FLEET_IDE_FLEET_REPO };
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

beforeEach(() => {
  process.env.HOME = home;
  process.env.FLEET_IDE_FLEET_REPO = path.join(root, "no-fleet");
  for (const dir of ["home", "no-fleet"]) fs.rmSync(path.join(root, dir), { recursive: true, force: true });
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(vault, { recursive: true });
  clearSourceCache();
});
after(() => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

const DOCS: Candidate[] = [
  { id: "skill:pr", kind: "skill", title: "pr: Use when writing a PR body.", path: "/skills/pr/SKILL.md", text: "Write a pull request body that explains why the change matters." },
  { id: "skill:tdd", kind: "skill", title: "tdd: red green refactor", path: "/skills/tdd/SKILL.md", text: "Write the failing test first, then make it pass, then tidy the code." },
  { id: "note:shop", kind: "note", title: "Shop", path: "/vault/projects/shop.md", text: "The shop sells hats and coats." },
  { id: "lesson:1", kind: "lesson", title: "Measure twice", text: "Measure twice and cut once before changing anything." },
  { id: "run:ses_1", kind: "run", title: "Fix the checkout button", path: "ses_1", text: "Asked: make the checkout button green. changed app/cart.tsx" },
  { id: "tool:blender", kind: "tool", title: "Blender", text: "Blender server: execute_blender_code, render a 3d mesh" },
  { id: "role:reviewer", kind: "role", title: "reviewer", text: "Reviews changes without editing, compares with the request and lists gaps." },
];

test("words find a body phrase and meaning finds related words the message does not use", () => {
  const words = pick("pull request text", DOCS);
  assert.equal(words.items[0]?.id, "skill:pr");
  const meaning = pick("verify a fix with an automated check", DOCS);
  assert.ok(meaning.items.some((i) => i.id === "skill:tdd"), "a check is a test");
  const related = pick("render an object in blender", DOCS);
  assert.equal(related.items[0]?.id, "tool:blender");
  const review = pick("look over the changes and list the gaps without editing", DOCS);
  assert.equal(review.items[0]?.id, "role:reviewer");
});

test("three at most, and nothing for a follow-up that says no new thing", () => {
  const many = DOCS.concat(DOCS.map((d) => ({ ...d, id: d.id + "x", title: d.title + " extra" })));
  const res = pick("hats coats pull request test blender checkout button measure twice", many);
  assert.ok(res.items.length <= 3);
  assert.equal(pick("yes go ahead", DOCS).items.length, 0);
  assert.equal(pick("continue", DOCS).items.length, 0);
  assert.equal(pick("looks fine", DOCS).items.length, 0);
  assert.equal(pick("", DOCS).items.length, 0);
  assert.match(pickerNote(pick("pull request text", DOCS)), /PICKED FOR THIS MESSAGE[\s\S]*\[skill\]/);
  assert.equal(pickerNote(pick("yes", DOCS)), "");
});

test("Fleet's word patterns stay a strong hint", () => {
  write(path.join(vault, "skills.json"), JSON.stringify({
    max_categories: 2,
    roots: { shared: path.join(home, ".agents", "skills") },
    categories: [
      { id: "pr", name: "Pull request", when: ["\\bpull request\\b"], read: ["shared:pr"] },
      { id: "bug", name: "Bug", when: ["\\bbug\\b"], read: ["shared:tdd"] },
    ],
  }));
  write(path.join(home, ".agents", "skills", "pr", "SKILL.md"), "---\nname: pr\ndescription: PR body\n---\nbody\n");
  write(path.join(home, ".agents", "skills", "tdd", "SKILL.md"), "---\nname: tdd\n---\nbody\n");
  const offered = pickForMessage("this needs a pull request please", { project, vault, fresh: true });
  assert.equal(offered.items[0]?.id, "skill:pr");
  assert.equal(offered.items[0]?.hint, true);
  assert.match(pickerNote(offered), /\[pattern\]/);
});

test("the picker covers skills full text, notes, lessons, past runs, tools and roles", () => {
  write(path.join(home, ".agents", "skills", "tdd", "SKILL.md"), "---\nname: tdd\ndescription: Build first\n---\nSecret body phrase: reverse the polarity of the flux capacitor.\n");
  write(path.join(vault, "projects", "shop.md"), "---\nname: Shop\n---\n# Shop\nSells hats.\n");
  write(path.join(vault, "lessons.md"), "# Top lessons\n\n- [2x, 2026-01-01] Never commit a wallet key.\n");
  const store = {
    listSessions: () => [{ id: "ses_old", projectId: "p1", fxSessionId: null, title: "Green checkout", createdAt: 1, updatedAt: 2, status: "idle" as const, turns: 1 }],
    readCompactedEvents: () => [{ seq: 1, at: 1, type: "user.message", data: { text: "make the checkout button green" } }],
  };
  const servers = [{ name: "blender", offer: { tools: [{ name: "render_mesh", description: "Render a 3d mesh" }] } }];
  const opts = { project, vault, store, projectId: "p1", excludeSessionId: "ses_now", servers, learned: ["Look before you change a file."], fresh: true };
  assert.equal(pickForMessage("reverse the polarity of the flux capacitor", opts).items[0]?.id, "skill:tdd", "matched in the skill body");
  assert.equal(pickForMessage("what are the hats in the shop note", opts).items[0]?.id, "note:shop");
  assert.equal(pickForMessage("wallet key lesson", opts).items[0]?.kind, "lesson");
  assert.equal(pickForMessage("what did the green checkout run change", opts).items.some((i) => i.id === "run:ses_old"), true);
  assert.equal(pickForMessage("render a 3d mesh", opts).items.some((i) => i.id === "tool:blender"), true);
  assert.equal(pickForMessage("who reviews the changes and lists gaps", opts).items.some((i) => i.id === "role:reviewer"), true);
  assert.equal(pickForMessage("yes continue", opts).items.length, 0);
});

test("picking is fast", () => {
  const docs: Candidate[] = Array.from({ length: 300 }, (_, i) => ({
    id: "skill:" + i,
    kind: "skill",
    title: "skill " + i + " build a thing",
    path: "/skills/" + i + "/SKILL.md",
    text: "A long workflow about building and checking software with tests, notes and careful review. ".repeat(20),
  }));
  pick("build a thing with tests", docs, { cacheKey: "speed" });
  const start = performance.now();
  for (let i = 0; i < 20; i++) pick("build a thing with tests " + i, docs, { cacheKey: "speed" });
  const each = (performance.now() - start) / 20;
  assert.ok(each < 50, "each pick takes " + each.toFixed(1) + " ms");
});

test("the log keeps what was offered, what was opened and how the job ended", () => {
  const dir = path.join(root, "data");
  fs.mkdirSync(dir, { recursive: true });
  const offered = pick("pull request text", DOCS);
  logOffered(dir, { sessionId: "ses_log", turnId: "turn_1", projectId: "p1", message: "pull request text", offered });
  logOpened(dir, "ses_log", { name: "read_file", rawInput: { path: "/skills/pr/SKILL.md" } });
  logEnded(dir, { sessionId: "ses_log", turnId: "turn_1", word: "VERIFIED", line: "Done and checked." });
  const rows = fs.readFileSync(path.join(dir, "picker.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.t), ["offered", "opened", "ended"]);
  assert.equal(rows[0].offered.length, offered.items.length);
  assert.equal(rows[0].offered[0].id, offered.items[0]!.id);
  assert.equal(rows[1].id, rows[0].offered[0].id);
  assert.equal(rows[2].word, "VERIFIED");
  assert.equal(fs.statSync(path.join(dir, "picker.jsonl")).mode & 0o077, 0);
});

test("a message's blocks carry the picker note and the log, and practice gets neither", async () => {
  write(path.join(home, ".agents", "skills", "tdd", "SKILL.md"), "---\nname: tdd\ndescription: red green\n---\nWrite the failing test first.\n");
  const dir = path.join(root, "data2");
  fs.mkdirSync(dir, { recursive: true });
  const shared = {
    learned: { textFor: () => [], forMessage: () => [], recordUse: () => {} },
    store: { dir, getVaultPath: () => vault, listSessions: () => [], readEvents: () => [] },
    servers: { cached: () => [] },
  } as unknown as Shared;
  const agent = { project: () => ({ path: project }), story: () => null, typed: (m: string) => m, boxed: false, box: () => ({ reads: [] }) } as unknown as Agent;
  const rec = (over: Partial<SessionRec> = {}) => ({ id: "ses_msg", projectId: "p1", ...over }) as unknown as SessionRec;
  const out = (await messageBlocks(shared, agent, rec(), "write a failing test first with tdd", [], [], "turn_9")).filter((b) => b.type === "text").map((b) => b.text).join("\n");
  assert.match(out, /PICKED FOR THIS MESSAGE/);
  assert.match(out, /tdd/);
  const rows = fs.readFileSync(path.join(dir, "picker.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(rows[0].t, "offered");
  assert.equal(rows[0].turnId, "turn_9");
  fs.rmSync(path.join(dir, "picker.jsonl"));
  const practice = { ...rec(), practice: { rules: [], hide: [], memoryOf: "p1" } } as SessionRec;
  const bare = (await messageBlocks(shared, agent, practice, "write a failing test first", [], [])).filter((b) => b.type === "text").map((b) => b.text).join("\n");
  assert.doesNotMatch(bare, /PICKED FOR THIS MESSAGE/);
  assert.equal(fs.existsSync(path.join(dir, "picker.jsonl")), false);
});

test("a fitting skill beats a broad project note, and a typo still reads as its word", () => {
  const skill = { id: "skill:video-production", kind: "skill" as const, title: "video-production: video ads", path: "/skills/video-production/SKILL.md", text: "Make and check video ads, characters and shots for a game." };
  const wide = { id: "note:wide", kind: "note" as const, title: "wide", path: "/vault/wide.md", text: "The shop sells hats and coats. video ads characters game shots. " + "other words about many things in this project ".repeat(400) };
  assert.equal(pick("make the video ads characters in our game", [wide, skill]).items[0]?.id, "skill:video-production");
  assert.ok(pick("be sure to reveiw the changes and list the gaps", DOCS).items.some((i) => i.id === "role:reviewer"));
});

test("skills in old folders are not counted, but the picker still offers them", () => {
  const old = path.join(home, ".claude", "skills", "old-one", "SKILL.md");
  write(path.join(project, ".agents", "skills", "new-one", "SKILL.md"), "---\nname: new-one\ndescription: new\n---\nNew body.\n");
  write(old, "---\nname: old-one\ndescription: old\n---\nOld body phrase: polish the brass lantern.\n");
  write(path.join(home, ".codex", "skills", "old-two", "SKILL.md"), "---\nname: old-two\ndescription: old\n---\nOld body.\n");
  write(path.join(project, "skills", "old-three", "SKILL.md"), "---\nname: old-three\ndescription: old\n---\nOld body.\n");
  const access = skillAccess(project);
  assert.deepEqual([...access.names.keys()], ["new-one"]);
  assert.deepEqual([...access.legacy.keys()].sort(), ["old-one", "old-three", "old-two"]);
  assert.ok(access.mounts.some((m) => m.to === path.join(home, ".claude", "skills")), "the old folder is still readable in the box");
  const offered = pickForMessage("polish the brass lantern", { project, vault, fresh: true });
  assert.equal(offered.items[0]?.id, "skill:old-one");
  assert.equal(offered.items[0]?.path, old);
});

test("a note named untitled is still named by the rest of its name", () => {
  write(path.join(vault, "projects", "untitled-card-game.md"), "---\nname: untitled-card-game\n---\n# Card game\n\nLook at the card art of each set.\n");
  const offered = pickForMessage("look at the anime card game card art from one set", { project, vault, fresh: true });
  assert.equal(offered.items[0]?.id, "note:untitled-card-game");
});

test("older lessons kept outside Fleet's cap are still offered", () => {
  write(path.join(vault, "lessons.md"), "# Top lessons\n\n- [1x, 2026-01-01] Never commit a wallet key.\n");
  write(path.join(vault, "lessons-archive.md"), "# Older lessons, kept for the picker\n\n- [2x, 2025-12-01] Always warm the flux capacitor before takeoff.\n");
  const offered = pickForMessage("warm the flux capacitor before takeoff", { project, vault, fresh: true });
  assert.ok(offered.items.some((i) => i.kind === "lesson" && i.text.includes("flux capacitor")));
});
