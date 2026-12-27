// Real git worktree isolation, Catch-22 removal, By-Job routing, SwarmBoard and /api/sessions/:id/swarm|worktree routes.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { canIsolateWorktree, createWorktree, mergeWorktree, removeWorktree, worktreeDiff, worktreeStatus } from "../src/run/worktrees.ts";
import { Folders } from "../src/run/folders.ts";
import { Asks } from "../src/run/asks.ts";
import { BIG, SEPARATE, reviewRequest, splitRequest } from "../src/run/crew.ts";
import { helperAllowed, rememberRun } from "../src/run/helper-record.ts";
import { familyOf, routeHelper, tierForRole } from "../src/run/routing.ts";
import { SwarmBoard } from "../src/run/swarm-board.ts";
import { createSwarmRoutes } from "../src/routes/swarm.ts";
import { Store } from "../src/store.ts";
import { Events } from "../src/run/events.ts";
import { defaultHooks } from "../src/run/hooks.ts";
import type { FileChange } from "../src/snapshots.ts";

const GIT_ENV = { PATH: process.env.PATH, HOME: os.homedir(), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

function scratchDir(t: { after: (fn: () => unknown) => void }, prefix: string): string {
  const base = path.join(os.homedir(), "Work", "scratch");
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeGitRepo(dir: string, withCommit = true): string {
  fs.mkdirSync(dir, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: dir, env: GIT_ENV });
  fs.writeFileSync(path.join(dir, "README.md"), "# Demo\n");
  if (withCommit) {
    execFileSync("git", ["add", "README.md"], { cwd: dir, env: GIT_ENV });
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=t@local", "commit", "-q", "-m", "init"], { cwd: dir, env: GIT_ENV });
  }
  return dir;
}

test("worktrees isolate committed git repos under scratch, report diff/status, merge cleanly and abort conflicts safely", (t) => {
  const root = scratchDir(t, "wt-test-");
  const unborn = makeGitRepo(path.join(root, "unborn"), false);
  assert.equal(canIsolateWorktree(unborn).ok, false, "unborn repo stays on folder lock");

  const repo = makeGitRepo(path.join(root, "demo"), true);
  assert.equal(canIsolateWorktree(repo).ok, true);

  const wtRoot = path.join(root, "worktrees");
  const wt = createWorktree(repo, "ses_alpha", { rootDir: wtRoot });
  assert.ok(wt.path.startsWith(wtRoot), `worktree lives under scratch root: ${wt.path}`);
  assert.equal(wt.baseRef, "main");
  assert.match(wt.branch, /^stolos\/ses_alpha$/);

  fs.writeFileSync(path.join(wt.path, "feature.ts"), "export const x = 42;\n");
  fs.writeFileSync(path.join(wt.path, "README.md"), "# Modified unstaged\n");
  fs.writeFileSync(path.join(wt.path, "a.ts"), "export const a = 1;\n");
  execFileSync("git", ["add", "a.ts"], { cwd: wt.path, env: GIT_ENV });
  const st = worktreeStatus(wt);
  assert.equal(st.exists, true);
  assert.equal(st.dirty, true);
  assert.ok(st.changedFiles.includes("feature.ts"), `missing untracked feature.ts: ${JSON.stringify(st.changedFiles)}`);
  assert.ok(st.changedFiles.includes("README.md"), `must preserve leading char on unstaged ' M README.md': ${JSON.stringify(st.changedFiles)}`);
  assert.ok(st.changedFiles.includes("a.ts"), `missing staged a.ts: ${JSON.stringify(st.changedFiles)}`);
  assert.equal(st.changedFiles.includes("EADME.md"), false, "must never truncate first char of unstaged filename");
  fs.writeFileSync(path.join(wt.path, "README.md"), "# Demo\n");
  execFileSync("git", ["reset", "-q", "HEAD", "a.ts"], { cwd: wt.path, env: GIT_ENV });
  fs.rmSync(path.join(wt.path, "a.ts"));

  const diff = worktreeDiff(wt);
  assert.ok(diff.files.includes("feature.ts"));

  const merged = mergeWorktree(repo, wt, { commitMessage: "Add feature" });
  assert.equal(merged.ok, true);
  assert.equal(merged.merged, true);
  assert.equal(fs.readFileSync(path.join(repo, "feature.ts"), "utf8"), "export const x = 42;\n");
  assert.equal(fs.existsSync(wt.path), false, "worktree cleaned up after merge");

  // Conflict safety: conflicting edit on main aborts cleanly without leaving main broken.
  const wt2 = createWorktree(repo, "ses_conflict", { rootDir: wtRoot });
  fs.writeFileSync(path.join(wt2.path, "README.md"), "# From worktree\n");
  fs.writeFileSync(path.join(repo, "README.md"), "# From main\n");
  execFileSync("git", ["add", "README.md"], { cwd: repo, env: GIT_ENV });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=t@local", "commit", "-q", "-m", "main edit"], { cwd: repo, env: GIT_ENV });

  const conflict = mergeWorktree(repo, wt2, { commitMessage: "wt edit" });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
  assert.equal(fs.readFileSync(path.join(repo, "README.md"), "utf8"), "# From main\n");
  assert.equal(removeWorktree(repo, wt2, true).ok, true);
});

test("Folders.takeOrWorktree isolates a second concurrent run without blocking on a modal card", async (t) => {
  const root = scratchDir(t, "folders-wt-");
  const repo = makeGitRepo(path.join(root, "app"), true);
  const prevRoot = process.env.STOLOS_WORKTREE_ROOT;
  process.env.STOLOS_WORKTREE_ROOT = path.join(root, "worktrees");
  t.after(() => {
    if (prevRoot === undefined) delete process.env.STOLOS_WORKTREE_ROOT;
    else process.env.STOLOS_WORKTREE_ROOT = prevRoot;
  });

  const folders = new Folders();
  const asks: any[] = [];
  const askBag = new Asks((type, data) => { if (type === "ask") asks.push(data); }, () => {});
  const ac = new AbortController();

  const first = await folders.takeOrWorktree(repo, "ses_1", () => ({ title: "Run 1", asking: false }), ac.signal, askBag);
  assert.ok(first);
  assert.equal(first.worktree, undefined, "first run uses main checkout");

  let readyWt: any = null;
  const second = await folders.takeOrWorktree(repo, "ses_2", () => ({ title: "Run 2", asking: false }), ac.signal, askBag, (wt) => { readyWt = wt; });
  assert.ok(second);
  assert.ok(second.worktree, "second run got an isolated worktree");
  assert.equal(readyWt?.branch, second.worktree?.branch);
  assert.equal(asks.length, 0, "no modal block was raised");

  second();
  first();
  if (second.worktree) removeWorktree(repo, second.worktree, true);
});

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

test("SwarmBoard persists JSONL + Fleet-compatible members.json and swarm HTTP routes serve & merge worktrees", async (t) => {
  const root = scratchDir(t, "swarm-api-");
  const repo = makeGitRepo(path.join(root, "repo"), true);
  const store = new Store(path.join(root, "data"));
  const proj = store.addProject(repo);
  const wt = createWorktree(repo, "ses_api", { rootDir: path.join(root, "wt") });
  fs.writeFileSync(path.join(wt.path, "ok.txt"), "shipped\n");
  store.addSession({
    id: "ses_api",
    projectId: proj.id,
    fxSessionId: null,
    title: "Swarm run",
    createdAt: 1,
    updatedAt: 1,
    status: "idle",
    turns: 1,
    worktree: wt,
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
  assert.equal(got.data.worktreeStatus.dirty, true);

  const membersRaw = JSON.parse(fs.readFileSync(new SwarmBoard(store.dir).membersPath("ses_api"), "utf8"));
  assert.equal(membersRaw.head, 1);
  assert.equal(membersRaw.members.verifier.state, "done");

  const merged = await reqJson("/api/sessions/ses_api/worktree/merge", { message: "Land ok.txt" });
  assert.equal(merged.status, 200);
  assert.equal(merged.data.merged, true);
  assert.equal(fs.readFileSync(path.join(repo, "ok.txt"), "utf8"), "shipped\n");
  assert.equal(store.getSession("ses_api")?.worktree, undefined);
});
