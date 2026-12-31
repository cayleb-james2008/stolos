// The notes folder and the local SQLite search index of notes, skills and earlier runs, and the /api/memory routes.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { MemoryIndex, isTrivialPrompt } from "../src/memory-index.ts";
import { clearSourceCache, pickForMessage } from "../src/picker-sources.ts";
import { createMemoryRoutes } from "../src/routes/memory.ts";
import { Store } from "../src/store.ts";
import { Runs } from "../src/run/runs.ts";

const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

test("SQLite FTS5 indexes all 71/71 symlinked skills, excludes vault/archive/, and routes Stage-1 + Stage-2", (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-mem-tiers-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, "home");
  const vault = path.join(home, "Work", "vault");
  const realStore = path.join(home, "real-skills");
  const agentsSkills = path.join(home, ".agents", "skills");
  fs.mkdirSync(agentsSkills, { recursive: true });

  // Create 71 symlinked skills across ~/.agents/skills to prove 71/71 symlink indexing.
  for (let i = 1; i <= 71; i++) {
    const name = i === 1 ? "omarchy-diagnose-crash" : i === 2 ? "leanrea" : `symlink-skill-${String(i).padStart(2, "0")}`;
    const target = path.join(realStore, name);
    const body = i === 1
      ? "---\nname: omarchy-diagnose-crash\ndescription: Diagnose crashes from systemd-coredump and coredumpctl segfault backtraces\n---\nRun coredumpctl gdb to symbolize SIGSEGV segfault crashes.\n"
      : i === 2
        ? "---\nname: leanrea\ndescription: Reverse engineer Electron JS bundles and native binaries\n---\nInspect Electron asar bundles and reverse engineer auth.\n"
        : `---\nname: ${name}\ndescription: Skill ${i} helper\n---\nBody for ${name}.\n`;
    write(path.join(target, "SKILL.md"), body);
    fs.symlinkSync(target, path.join(agentsSkills, name));
  }

  // Add all 5 skills.json roots (fleet, openro, shared, vendor, library) + vault + archive note.
  const openro = path.join(home, "Work", "projects", "open-ro", "skills", "openro-quality");
  const library = path.join(home, ".skill-library", "packs");
  write(path.join(openro, "polished-hud", "SKILL.md"), "---\nname: polished-hud\ndescription: Roblox shop HUD\n---\nPolish Roblox HUD.\n");
  write(path.join(library, "roblox", "roblox-luau", "SKILL.md"), "---\nname: roblox-luau\ndescription: Roblox Luau patterns\n---\nLuau patterns.\n");
  write(path.join(vault, "projects", "drip-or-drop-anime.md"), "# Drip or Drop Anime\n\n## Now\n- Shop UI polish.\n");
  write(path.join(vault, "archive", "stale-secret-old.md"), "# Stale Archive\n\nArchived banana-xylophone token should never appear.\n");
  write(path.join(vault, "skills.json"), JSON.stringify({
    max_categories: 2,
    roots: {
      fleet: path.join(home, "Work", "projects", "fleet", "skills"),
      openro,
      shared: agentsSkills,
      vendor: path.join(home, "Work", "vendor"),
      library,
    },
    categories: [
      {
        id: "roblox-ui",
        name: "Roblox UI",
        scope_markers: ["default.project.json"],
        when: ["\\bshop\\s+ui\\b", "\\bhud\\b"],
        read: ["openro:polished-hud"],
      },
    ],
  }));

  const robloxProj = path.join(home, "Work", "projects", "drip-or-drop-anime");
  write(path.join(robloxProj, "default.project.json"), "{}\n");

  const idx = new MemoryIndex(path.join(root, "index.sqlite"));
  t.after(() => idx.close());
  const stats = idx.reindex({ vault, project: robloxProj, home });
  assert.ok(stats.skills >= 73, `expected >= 73 skills (71 symlinks + openro + library), got ${stats.skills}`);
  assert.equal(idx.search("banana-xylophone").length, 0, "vault/archive/ must be excluded");

  // Stage-1 deterministic catalog rule fires when given resolved project cwd containing default.project.json.
  const robloxRouted = idx.routeSkills("check the shop UI", { project: robloxProj, vault, home });
  assert.equal(robloxRouted[0]?.slug, "polished-hud");
  assert.equal(robloxRouted[0]?.source, "catalog");

  // Stage-2 strict BM25 fallback (<= -8.0) catches domain skills without catalog regexes.
  const crashRouted = idx.routeSkills("fix crashing app and check coredumpctl segfault backtrace", { project: root, vault, home });
  assert.ok(crashRouted.some((s) => s.slug === "omarchy-diagnose-crash" && s.source === "fts5"), `got ${JSON.stringify(crashRouted)}`);

  // Real host check (read-only): if ~/.agents/skills has symlinks, MemoryIndex resolves 100% of valid ones.
  const realAgents = path.join(os.homedir(), ".agents", "skills");
  if (fs.existsSync(realAgents)) {
    const expectedReal = fs.readdirSync(realAgents).filter((name) => {
      try { return fs.statSync(path.join(fs.realpathSync(path.join(realAgents, name)), "SKILL.md")).isFile(); } catch { return false; }
    }).length;
    const hostIdx = new MemoryIndex(":memory:");
    t.after(() => hostIdx.close());
    const hostStats = hostIdx.reindex({ vault: null, home: os.homedir() });
    assert.ok(hostStats.skills >= expectedReal, `expected all ${expectedReal} host skills indexed, got ${hostStats.skills}`);
  }
});

test("0/3 trivial-prompt false positives across MemoryIndex and picker", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-trivial-fp-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, "home");
  const vault = path.join(home, "Work", "vault");
  const project = path.join(home, "Work", "shop");
  const prevHome = process.env.HOME;
  process.env.HOME = home;
  t.after(() => { process.env.HOME = prevHome; clearSourceCache(); });
  write(path.join(home, ".agents", "skills", "pr", "SKILL.md"), "---\nname: pr\ndescription: Pull requests and README edits\n---\nRead README and rename variables.\n");
  write(path.join(vault, "projects", "shop.md"), "# Shop\nRead README.md and rename foo to bar.\n");
  fs.mkdirSync(project, { recursive: true });
  clearSourceCache();

  const idx = new MemoryIndex(":memory:");
  t.after(() => idx.close());
  idx.reindex({ vault, project, home });

  const negatives = [
    "Read README.md and reply in one plain sentence with the project title. Do not modify any files.",
    "Reply with OK",
    "Rename the variable foo to bar in index.ts",
  ];
  for (const prompt of negatives) {
    assert.equal(isTrivialPrompt(prompt), true, `expected trivial: ${prompt}`);
    assert.deepEqual(idx.routeSkills(prompt, { project, vault, home }), [], `MemoryIndex FP on: ${prompt}`);
    assert.deepEqual(pickForMessage(prompt, { project, vault, fresh: true }).items, [], `picker FP on: ${prompt}`);
  }
});

test("memory HTTP routes serve status, search and reindex", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-mem-routes-")));
  const vault = path.join(root, "vault");
  write(path.join(vault, "projects", "solos.md"), "# Stolos IDE\n\n## Now\n- Hybrid three-tier memory.\n");
  const store = new Store(path.join(root, "data"));
  store.setVaultPath(vault);
  const runs = new Runs({ store });
  const handler = createMemoryRoutes({ runs, store });

  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const parts = url.pathname.split("/").filter(Boolean);
    if (!(await handler(req, res, req.method || "GET", url, parts))) { res.writeHead(404); res.end(); }
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
  t.after(async () => {
    await new Promise<void>((r) => srv.close(() => r()));
    await runs.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;

  const st = await (await fetch(base + "/api/memory/status")).json() as any;
  assert.equal(st.ok, true);
  assert.ok(st.index.vault >= 1);

  const srch = await (await fetch(base + "/api/memory/search?q=three-tier+memory")).json() as any;
  assert.ok(srch.results.some((r: any) => r.slug === "solos"));

  const re = await (await fetch(base + "/api/memory/reindex", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json() as any;
  assert.equal(re.ok, true);
  assert.ok(re.stats.docs >= 1);
});
