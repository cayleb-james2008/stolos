// Which project his words mean. Made-up first messages, then his real ones from his own history.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { whichProject, type KnownProject } from "../src/run/which-project.ts";
import { knownProjects } from "../src/run/projects.ts";
import { boot, request } from "./server-kit.ts";

const KNOWN: KnownProject[] = [
  { name: "Kairos", path: "/p/kairos" },
  { name: "Open-Ro", path: "/p/open-ro" },
  { name: "Fleet", path: "/p/fleet" },
  { name: "Snipe For Packs", path: "/p/snipe-for-packs" },
  { name: "Stolos", path: "/p/stolos" },
  { name: "Roblox", path: "/p/roblox" },
];

test("made-up first messages find the right project or none", () => {
  const cases: Array<[string, string | null]> = [
    ["Kairos: fix the login bug", "Kairos"],
    ["update my antigravity desktop app", null],
    ["what is 3% of 5,000", null],
    ["open ro and make the header blue", "Open-Ro"],
    ["Open-Ro: add a footer", "Open-Ro"],
    ["openro needs a new logo", "Open-Ro"],
    ["in Snipe for Packs, rename x to y", "Snipe For Packs"],
    ["fix the openroad map", null],
    ["fix the stolosk tool", null],
    ["/fleet build me a cube", null],
    ["use the fleet skill to plan this", null],
    ["open the fleet plugin and Kairos at once", "Kairos"],
    ["use the fleet skill then fix Open-Ro", "Open-Ro"],
  ];
  for (const [text, expected] of cases) {
    assert.equal(whichProject(text, KNOWN)?.name ?? null, expected, text);
  }
});

test("with two names the first one in his words counts", () => {
  assert.equal(whichProject("Kairos first, then Roblox", KNOWN)?.name, "Kairos");
  assert.equal(whichProject("Roblox first, then Kairos", KNOWN)?.name, "Roblox");
});

test("kAIROS and kai-ros and k a i r o s are all Kairos, under 5 ms", () => {
  assert.equal(whichProject("KAIROS: ship it", KNOWN)?.name, "Kairos");
  assert.equal(whichProject("kai ros: ship it", KNOWN)?.name, "Kairos");
  assert.equal(whichProject("open-ro and open ro", KNOWN)?.path, "/p/open-ro");
  const started = performance.now();
  for (let i = 0; i < 200; i++) whichProject("Kairos: fix the login bug in Open-Ro", KNOWN);
  assert.ok((performance.now() - started) / 200 < 5, "whichProject is slower than 5 ms");
});

test("known projects come from the list and from notes with paths in their head", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-which-")));
  const listDir = path.join(root, "shop");
  const vault = path.join(root, "vault");
  const notes = path.join(vault, "projects");
  const openRo = path.join(root, "games", "open-ro");
  for (const dir of [listDir, notes, openRo]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(notes, "open-ro.md"), "---\ntype: project\npaths:\n  - " + openRo + "\n  - /elsewhere\n---\n# Open Ro\n");
  fs.writeFileSync(path.join(notes, "inline.md"), "---\nname: inline\npaths: [~/inline]\n---\n# Inline\n");
  fs.writeFileSync(path.join(notes, "nopaths.md"), "---\nname: nopaths\n---\n# No paths\n");
  fs.writeFileSync(path.join(notes, "umbrella.md"), "---\npaths:\n  - " + path.join(root, "one") + "\n  - " + path.join(root, "two") + "\n---\n");
  fs.writeFileSync(path.join(notes, "named.md"), "---\npaths:\n  - " + path.join(root, "other") + "\n  - " + path.join(root, "named") + "\n---\n");
  fs.writeFileSync(path.join(notes, "list.md"), "no head here\n");
  const store = { listProjects: () => [{ id: "1", name: "Shop", path: listDir, addedAt: 1 }], getVaultPath: () => vault } as never;
  try {
    assert.deepEqual(knownProjects(store), [
      { name: "Shop", path: listDir },
      { name: "inline", path: path.join(os.homedir(), "inline") },
      { name: "named", path: path.join(root, "named") },
      { name: "open-ro", path: openRo },
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("GET /api/projects/for answers from the list and the notes", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-which-http-")));
  const listDir = path.join(root, "shop");
  const vault = path.join(root, "vault");
  const notes = path.join(vault, "projects");
  const openRo = path.join(root, "open-ro");
  for (const dir of [listDir, notes, openRo]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(notes, "open-ro.md"), "---\npaths:\n  - " + openRo + "\n---\n");
  const { runs, store, server, port } = await boot();
  try {
    store.setVaultPath(vault);
    store.addProject(listDir);
    const headers = { host: "127.0.0.1:" + port };
    const one = await request(port, "GET", "/api/projects/for?text=" + encodeURIComponent("Open Ro: fix it"), { headers });
    assert.equal(one.status, 200);
    assert.deepEqual(JSON.parse(one.text), { project: { name: "open-ro", path: openRo } });
    const none = await request(port, "GET", "/api/projects/for?text=" + encodeURIComponent("what is 3% of 5,000"), { headers });
    assert.deepEqual(JSON.parse(none.text), { project: null });
    const listed = await request(port, "GET", "/api/projects/for?text=shop+needs+a+button", { headers });
    assert.deepEqual(JSON.parse(listed.text), { project: { name: "shop", path: listDir } });
  } finally {
    await runs.dispose();
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const PRIVATE = path.join(os.homedir(), "Work", "scratch", "stolos-iter", "notes", "his-messages.json");
const VAULT = path.join(os.homedir(), "Work", "vault");

test("none of his real first messages gets a wrong project", { skip: fs.existsSync(PRIVATE) && fs.existsSync(VAULT) ? false : "his private history is not on this computer" }, () => {
  const messages = JSON.parse(fs.readFileSync(PRIVATE, "utf8")) as Array<{ s: string; d: string; text: string }>;
  const known = knownProjects({ listProjects: () => [], getVaultPath: () => VAULT } as never);
  assert.ok(known.length > 5);
  const seen = new Set<string>();
  let checked = 0;
  for (const m of messages) {
    if (m.d !== "/home/cayleb" && m.d !== "/home/cayleb/Desktop") continue;
    if (seen.has(m.s)) continue;
    seen.add(m.s);
    checked++;
    const got = whichProject(m.text || "", known);
    if (!got) continue;
    // A project may only be named when its name is in his words as a whole word, and not only as a tool.
    const word = got.name.toLowerCase().replace(/[\s-]+/g, "");
    const words = (m.text || "").toLowerCase().replace(/[\s-]+/g, "");
    assert.ok(words.includes(word), "matched " + got.name + " without naming it, session " + m.s);
    const withoutTools = (m.text || "")
      .replace(/<conversations?\b[^>]*>[\s\S]*?<\/conversations?>/gi, " ")
      .replace(new RegExp("/" + got.name.replace(/[\s-]+/g, ""), "gi"), " ")
      .replace(new RegExp(got.name.replace(/[\s-]+/g, "") + "[`'\"]?\\s+(?:skill|skills|plugin|plugins|agent|agents|tool|tools|command|commands|subagent|subagents|mcp)\\b", "gi"), " ")
      .toLowerCase().replace(/[\s-]+/g, "");
    assert.ok(withoutTools.includes(word), "only a tool mention picked " + got.name + ", session " + m.s);
  }
  assert.ok(checked > 10);
});
