// Unit tests for progressive-disclosure drawers, global shortcuts, slash-menu viewport safety, and preview URL guards.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createServer } from "vite";
import { nextDrawer } from "../src/app/useDrawers.ts";
import { matchShortcut, type KeyLike } from "../src/app/useAppShortcuts.ts";
import { applyEvents, emptyRun } from "../src/lib/run-state.ts";

const vite = await createServer({
  root: path.join(import.meta.dirname, ".."),
  configFile: false,
  resolve: { alias: { "@": path.join(import.meta.dirname, "..", "src") } },
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});
after(() => vite.close());

const { computeSlashLayout } = await vite.ssrLoadModule("/src/components/chat/useSlash.tsx");
const { isSafePreviewUrl, extractArtifacts } = await vite.ssrLoadModule("/src/components/drawers/PreviewDrawer.tsx");

const key = (overrides: Partial<KeyLike>): KeyLike => ({
  key: "",
  code: "",
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...overrides,
});

test("drawer state starts closed and toggles, switches, and closes cleanly", () => {
  let state = nextDrawer(null, { type: "close" });
  assert.equal(state, null);
  state = nextDrawer(state, { type: "toggle", id: "files" });
  assert.equal(state, "files");
  state = nextDrawer(state, { type: "toggle", id: "terminal" });
  assert.equal(state, "terminal");
  state = nextDrawer(state, { type: "toggle", id: "terminal" });
  assert.equal(state, null);
  state = nextDrawer(state, { type: "open", id: "git" });
  assert.equal(state, "git");
  state = nextDrawer(state, { type: "close" });
  assert.equal(state, null);
});

test("global shortcuts map Cmd/Ctrl combos to drawers, palette, and Escape close", () => {
  assert.equal(matchShortcut(key({ key: "b", ctrlKey: true }), false), "files");
  assert.equal(matchShortcut(key({ key: "B", metaKey: true }), false), "files");
  assert.equal(matchShortcut(key({ key: "`", ctrlKey: true }), false), "terminal");
  assert.equal(matchShortcut(key({ key: "~", code: "Backquote", metaKey: true }), false), "terminal");
  assert.equal(matchShortcut(key({ key: "G", ctrlKey: true, shiftKey: true }), false), "git");
  assert.equal(matchShortcut(key({ key: "k", ctrlKey: true }), false), "palette");
  assert.equal(matchShortcut(key({ key: "P", metaKey: true, shiftKey: true }), false), "palette");
  assert.equal(matchShortcut(key({ key: "Escape" }), true), "close-drawer");
  assert.equal(matchShortcut(key({ key: "Escape" }), false), null);
  // The keys OpenCode's desktop app has for the same things.
  const ctrl = (k: string, more: Partial<KeyLike> = {}) => matchShortcut(key({ key: k, ctrlKey: true, ...more }), false);
  const shift = { shiftKey: true };
  assert.deepEqual(
    [ctrl("'"), ctrl("D", shift), ctrl("."), ctrl(">", { ...shift, code: "Period" }), ctrl("B", shift), ctrl("F", shift), ctrl("g"), ctrl("S", shift)],
    ["models", "effort", "mode", "mode", "run-list", "palette", "stop", "new-run"],
  );
  assert.equal(matchShortcut(key({ key: "ArrowUp", altKey: true }), false), "previous");
  assert.equal(matchShortcut(key({ key: "ArrowDown", altKey: true }), false), "next");
  // The window's own stay the window's.
  for (const own of ["n", "t", "w", "l", "r"]) assert.equal(ctrl(own), null, own);
  assert.equal(ctrl("T", shift), null);
  assert.equal(matchShortcut(key({ key: "b", ctrlKey: true, altKey: true }), false), null);
  assert.equal(matchShortcut(key({ key: "b" }), false), null);
});

test("slash menu opens above with room, flips below near top, and never clips viewport", () => {
  const bottomComposer = computeSlashLayout({ top: 720, bottom: 840 }, 900);
  assert.equal(bottomComposer.place, "above");
  assert.ok(bottomComposer.maxHeight <= 360 && bottomComposer.maxHeight >= 200);

  const topComposer = computeSlashLayout({ top: 80, bottom: 180 }, 600);
  assert.equal(topComposer.place, "below");
  assert.ok(topComposer.maxHeight <= 600 - 180 - 16);

  const tightComposer = computeSlashLayout({ top: 140, bottom: 480 }, 600);
  assert.equal(tightComposer.place, "above");
  assert.ok(tightComposer.maxHeight <= 140 - 16, "never exceeds space above viewport edge");
});

test("preview URL guard allows only localhost/loopback or /preview/ and rejects unsafe origins", () => {
  assert.equal(isSafePreviewUrl("http://localhost:3000/app"), true);
  assert.equal(isSafePreviewUrl("http://127.0.0.1:5173"), true);
  assert.equal(isSafePreviewUrl("/preview/abc123/index.html"), true);
  assert.equal(isSafePreviewUrl("/preview/../secret"), false);
  assert.equal(isSafePreviewUrl("javascript:alert(1)"), false);
  assert.equal(isSafePreviewUrl("data:text/html,<h1>hi</h1>"), false);
  assert.equal(isSafePreviewUrl("https://evil.example/steal"), false);
});

test("artifact extractor finds fenced ui, ui-html blocks, and tool pictures from run state", () => {
  const run = emptyRun();
  run.items = [
    { kind: "agent", id: "m1", text: 'Summary\n```ui\n{"piece":"stats","items":[]}\n```\n```ui-html\n<div>ok</div>\n```' },
    { kind: "work", id: "w1", steps: [], startedAt: 1, endedAt: 2, turnId: "t1", pictures: ["000001.png"] },
  ];
  const artifacts = extractArtifacts(run);
  assert.equal(artifacts.length, 3);
  assert.equal(artifacts[0]?.kind, "ui");
  assert.equal(artifacts[1]?.kind, "ui-html");
  assert.equal(artifacts[2]?.kind, "picture");
});

test("session.updated clears run.worktree after merge or discard", () => {
  let s = applyEvents(emptyRun(), [
    { seq: 1, at: 1, type: "worktree.ready", data: { path: "/wt/1", branch: "stolos/s1", baseRef: "main" } },
  ]);
  assert.equal(s.worktree?.branch, "stolos/s1");
  s = applyEvents(s, [
    { seq: 2, at: 2, type: "session.updated", data: { session: { id: "s1", projectId: "p1", status: "idle" } } },
  ]);
  assert.equal(s.worktree, null);
});
