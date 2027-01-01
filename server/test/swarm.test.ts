// Catch-22 removal, By-Job routing, SwarmBoard and the /api/sessions/:id/swarm routes.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { BIG, SEPARATE, reviewRequest, splitRequest } from "../src/run/crew.ts";
import { helperAllowed, rememberRun } from "../src/run/helper-record.ts";
import { familyOf, routeHelper, tierForRole } from "../src/run/routing.ts";
import { SwarmBoard } from "../src/run/swarm-board.ts";
import { createSwarmRoutes } from "../src/routes/swarm.ts";
import { Store } from "../src/store.ts";
import { Events } from "../src/run/events.ts";
import { defaultHooks } from "../src/run/hooks.ts";
import type { FileChange } from "../src/snapshots.ts";

function scratchDir(t: { after: (fn: () => unknown) => void }, prefix: string): string {
  const base = path.join(os.homedir(), "Work", "scratch");
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("Catch-22 removed: dynamic swarms & cold cross-family review are ON by default and never blocked for latency", (t) => {
  const dir = scratchDir(t, "crew-open-");
  assert.equal(helperAllowed(dir, BIG), true, "enabled on fresh empty record");
  assert.equal(helperAllowed(dir, SEPARATE), true, "splits enabled on fresh record");

  // Slower cold review that is equally or more accurate MUST stay enabled.
  for (let i = 0; i < 3; i++) rememberRun(dir, BIG, "solo", i < 2, 50, "claude/claude-opus-4-6");
  for (let i = 0; i < 3; i++) rememberRun(dir, BIG, "helper", true, 240, "claude/claude-opus-4-6");
  assert.equal(helperAllowed(dir, BIG, "claude/claude-opus-4-6"), true);

  // Only strictly worse accuracy after MIN_RUNS disables that shape.
  const bad = scratchDir(t, "crew-bad-");
  for (let i = 0; i < 3; i++) rememberRun(bad, BIG, "solo", true, 50, "m1");
  for (let i = 0; i < 3; i++) rememberRun(bad, BIG, "helper", false, 20, "m1");
  assert.equal(helperAllowed(bad, BIG, "m1"), false);

  const files: FileChange[] = [
    { path: "a.ts", status: "changed", added: 30, removed: 0, binary: false, size: 600 },
    { path: "b.ts", status: "changed", added: 35, removed: 0, binary: false, size: 700 },
  ];
  const rev = reviewRequest(files, dir, "claude/claude-opus-4-6")!;
  assert.match(rev, /cross-family model:/);
  assert.notEqual(familyOf(rev.match(/cross-family model: ([^)]+)\)/)?.[1]), "anthropic");

  const split = splitRequest(
    "1. Build the worktree manager module.\n2. Wire By-Job helper routing.\n3. Add swarm board API routes.",
    dir,
    "claude/claude-sonnet-4-6",
  )!;
  assert.match(split, /Routing by job:/);
});

test("By-Job routing assigns fast/mid/cross-family flagship models cleanly", () => {
  assert.equal(tierForRole("scout"), "fast");
  assert.equal(tierForRole("researcher"), "fast");
  assert.equal(tierForRole("builder"), "mid");
  assert.equal(tierForRole("architect"), "flagship");
  assert.equal(tierForRole("verifier"), "flagship");

  const available = ["claude/claude-haiku-4-5", "claude/claude-sonnet-4-6", "claude/claude-opus-4-6", "codex/gpt-6.1-terra", "google/gemini-4-neon"];
  assert.equal(routeHelper("scout", { available }).model, "claude/claude-haiku-4-5");
  assert.equal(routeHelper("builder", { available }).model, "claude/claude-sonnet-4-6");

  const vFromClaude = routeHelper("verifier", { authorModel: "claude/claude-opus-4-6", available });
  assert.equal(vFromClaude.crossFamily, true);
  assert.notEqual(vFromClaude.family, "anthropic");

  const vFromCodex = routeHelper("verifier", { authorModel: "codex/gpt-6.1-terra", available });
  assert.equal(vFromCodex.crossFamily, true);
  assert.notEqual(vFromCodex.family, "openai");
});

test("SwarmBoard persists JSONL + Fleet-compatible members.json and the swarm HTTP routes serve it", async (t) => {
  const root = scratchDir(t, "swarm-api-");
  const repo = path.join(root, "repo");
  fs.mkdirSync(repo);
  const store = new Store(path.join(root, "data"));
  const proj = store.addProject(repo);
  store.addSession({
    id: "ses_api",
    projectId: proj.id,
    fxSessionId: null,
    title: "Swarm run",
    createdAt: 1,
    updatedAt: 1,
    status: "idle",
    turns: 1,
  });

  const events = new Events(store);
  const emitted: any[] = [];
  events.subscribe((ev) => emitted.push(ev));
  const hooks = defaultHooks();
  let hooked = 0;
  hooks.onSwarmEvent = () => { hooked++; };

  const handler = createSwarmRoutes({ runs: { events, hooks } as any, store });
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const parts = url.pathname.split("/").filter(Boolean);
    if (!(await handler(req, res, req.method || "GET", url, parts))) {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  t.after(() => srv.close());
  const port = (srv.address() as any).port;
  const reqJson = async (p: string, body?: unknown): Promise<{ status: number; data: any }> => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
    return { status: r.status, data: await r.json() };
  };

  const posted = await reqJson("/api/sessions/ses_api/swarm/post", { agent: "verifier", role: "verifier", model: "codex/gpt-6.1-terra", kind: "done", text: "All checks green" });
  assert.equal(posted.status, 201);
  assert.equal(posted.data.post.seq, 1);
  assert.equal(hooked, 1);
  assert.ok(emitted.some((e) => e.type === "swarm.post" && e.data.agent === "verifier"));

  const got = await reqJson("/api/sessions/ses_api/swarm");
  assert.equal(got.status, 200);
  assert.equal(got.data.posts.length, 1);
  assert.equal(got.data.roster[0].name, "verifier");

  const membersRaw = JSON.parse(fs.readFileSync(new SwarmBoard(store.dir).membersPath("ses_api"), "utf8"));
  assert.equal(membersRaw.head, 1);
  assert.equal(membersRaw.members.verifier.state, "done");

});
