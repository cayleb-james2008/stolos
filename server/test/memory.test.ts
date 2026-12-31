// What an agent starts with, and what it may leave behind. Never his own notes: home and vault are made up here.
import test, { after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addStatus, projectNotePath, saveNote, startingMemory } from "../src/memory.ts";
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-memory-")));
const home = path.join(root, "home");
const vault = path.join(home, "notes");
const project = { name: "Shop", path: path.join(home, "shop") };
const fleet = path.join(root, "fleet");
const before = { HOME: process.env.HOME, FLEET_IDE_FLEET_REPO: process.env.FLEET_IDE_FLEET_REPO };
const NOTE = "---\ntype: project\nname: shop\npaths:\n  - " + project.path + "\nupdated: 2026-01-02\n---\n# Shop\n\n## Now\n- Sells hats.\n\n## Status\n- 1 Jan: opened.\n\n## Next\n- Coats.\n";

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const start = (over: Partial<Parameters<typeof startingMemory>[0]> = {}) => startingMemory({ project, vault, recentRuns: "", given: true, ...over });

beforeEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(fleet, { recursive: true, force: true });
  process.env.HOME = home;
  process.env.FLEET_IDE_FLEET_REPO = fleet;
  write(path.join(fleet, "fleet", "hooks.py"), "print('{}')\n");
  write(path.join(vault, "Home.md"), "# Home\n");
  write(path.join(vault, "projects", "shop.md"), NOTE);
  fs.mkdirSync(project.path, { recursive: true });
});
after(() => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

test("an agent is told where the notes are and which is this project's, and the screen lists only that", async () => {
  write(path.join(home, ".agents", "AGENTS.md"), "# Rules\nBe kind.\n");
  write(path.join(project.path, "AGENTS.md"), "x\n");
  const memory = await start({ recentRuns: "Record of recent runs.\n- 2026-01-01 | Hats" });
  assert.match(memory.text, new RegExp("^Your one rule file is ~/\\.agents/AGENTS\\.md"));
  assert.doesNotMatch(memory.text, /Be kind/, "in the box fx reads the file itself");
  assert.ok(memory.text.includes("notes for every agent in " + vault) && memory.text.includes("This project's note is ~/notes/projects/shop.md."));
  assert.match(memory.text, /EARLIER RUNS IN THIS PROJECT[^]*\| Hats/);
  assert.deepEqual(memory.loaded, {
    project: "Shop",
    notes: ["Your rules, ~/.agents/AGENTS.md", "Project note, ~/notes/projects/shop.md", "1 earlier run in this project", "This project's AGENTS.md"],
  });
  assert.equal(memory.note, path.join(vault, "projects", "shop.md"));
});

test("outside the box the rules are quoted, and a rule file of fx's own is left to fx", async () => {
  write(path.join(home, ".agents", "AGENTS.md"), "# Rules\nBe kind.\n");
  assert.match((await start({ given: false })).text, /Be kind/);
  write(path.join(home, ".fx", "AGENTS.md"), "Other rules.\n");
  const own = await start({ given: false });
  assert.doesNotMatch(own.text, /Be kind/);
  assert.match(own.text, /~\/\.fx\/AGENTS\.md/);
});

test("without Fleet the agent is only told where the notes are; without a vault nothing is said", async () => {
  fs.rmSync(fleet, { recursive: true });
  const pointer = await start();
  assert.equal(pointer.text, "The user keeps notes for every agent in " + vault + ". Read what fits this job before you start.");
  assert.deepEqual({ ...pointer, text: "" }, { text: "", loaded: { notes: [] }, note: null, canNote: true, rules: false });
  assert.deepEqual(await start({ vault: null }), { text: "", loaded: { notes: [] }, note: null, canNote: false, rules: false });
});

test("the note is the one that lists the folder, else the one named like it", () => {
  const listed = path.join(vault, "projects", "store-front.md");
  write(path.join(vault, "projects", "shop.md"), "# Shop\n");
  assert.equal(projectNotePath(project.path, vault), path.join(vault, "projects", "shop.md"));
  write(listed, "---\npaths:\n  - ~/shop\n---\n# Front\n");
  assert.equal(projectNotePath(project.path, vault), listed);
  assert.equal(projectNotePath(path.join(home, "office"), vault), null);
});

test("a note that is really outside the vault is never written to", async () => {
  write(path.join(home, "elsewhere.md"), "mine\n");
  fs.rmSync(path.join(vault, "projects", "shop.md"));
  fs.symlinkSync(path.join(home, "elsewhere.md"), path.join(vault, "projects", "shop.md"));
  assert.equal((await start()).note, null);
});

test("a line goes to the top of Status, and nothing else in the note moves", () => {
  const day = new Date(2026, 2, 5);
  assert.equal(addStatus(NOTE, "coats added.", day), NOTE.replace("2026-01-02", "2026-03-05").replace("- 1 Jan: opened.", "- 5 Mar (Stolos): coats added.\n- 1 Jan: opened."));
  assert.equal(addStatus("# A\n\n## Status (short)\n\n- old\n", "new", day), "# A\n\n## Status (short)\n\n- 5 Mar (Stolos): new\n- old\n");
  assert.equal(addStatus("# A\n\n## Next\n- b\n", "new", day), "# A\n\n## Status\n- 5 Mar (Stolos): new\n\n## Next\n- b\n");
  assert.equal(addStatus("# A", "new", day), "# A\n\n## Status\n- 5 Mar (Stolos): new\n");
  assert.equal(addStatus("", "new", day), "## Status\n- 5 Mar (Stolos): new\n");
});

test("a saved note is one line without secrets, once, with the file's own permissions", () => {
  const file = path.join(vault, "projects", "shop.md");
  fs.chmodSync(file, 0o600);
  const first = saveNote("  Hats:\n## Next\n- password=hunter22 is\tneeded ", file);
  assert.deepEqual(first, { saved: "Hats: ## Next - password=[redacted] is needed", answer: "Saved in shop.md." });
  const text = fs.readFileSync(file, "utf8");
  assert.match(text, /^## Status\n- \d+ \w{3} \(Stolos\): Hats: ## Next - password=\[redacted\] is needed\n- 1 Jan: opened\.$/m);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(saveNote("Hats: ## Next - password=hunter22 is needed", file).answer, "That is already in the note.");
  assert.match(saveNote("x".repeat(401), file).answer, /^Not saved: keep it to one line/);
  assert.match(saveNote("x", null).answer, /has no note/);
  assert.equal(fs.readFileSync(file, "utf8"), text);
});
