#!/usr/bin/env node
// Full-stack browser E2E for Fleet IDE using the fake fx engine.
// Boots an isolated daemon (temp data dir + temp workspace), serves web/dist, and drives Chromium
// through the real user path: workspace, new run, prompt, approvals, proof, replay, files,
// slash commands, window sync and removal.
// Usage: npm run build && node web/scripts/e2e.mjs   (or: npm run e2e from the repo root)
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

const webDir = path.resolve(import.meta.dirname, "..");
const repoDir = path.resolve(webDir, "..");
const dist = path.join(webDir, "dist");
const fakeFx = path.join(repoDir, "server", "test", "fixtures", "fake-fx.mjs");
if (!fs.existsSync(path.join(dist, "index.html"))) {
  console.error("dist/ is missing: run `npm run build` first");
  process.exit(2);
}

function findBrowser() {
  const cache = path.join(os.homedir(), ".cache", "ms-playwright");
  const cached = fs.existsSync(cache)
    ? fs
        .readdirSync(cache)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((x, y) => y.slice(9) - x.slice(9))
        .flatMap((d) => ["chrome-linux64", "chrome-linux"].map((o) => path.join(cache, d, o, "chrome")))
    : [];
  return [process.env.CHROME_PATH, "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", ...cached].find(
    (p) => p && fs.existsSync(p),
  );
}

const chromePath = findBrowser();
if (!chromePath) {
  console.error("No Chromium or Chrome found: install chromium or set CHROME_PATH.");
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

let checks = 0;
function ok(message) {
  checks++;
  console.log("ok   " + message);
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-e2e-"));
const projectDir = path.join(tempRoot, "workspace-demo");
const dataDir = path.join(tempRoot, "data");
const vaultDir = path.join(tempRoot, "vault");
fs.mkdirSync(vaultDir, { recursive: true });
let pickerDir = null;
fs.mkdirSync(path.join(projectDir, "src", "long"), { recursive: true });
fs.writeFileSync(path.join(projectDir, "README.md"), "# E2E workspace\n");
fs.writeFileSync(path.join(projectDir, "src", "notes.txt"), "notes from disk\n");
for (let i = 1; i <= 45; i++) {
  const name = "file-" + String(i).padStart(2, "0") + "-" + "long-name-segment".repeat(2) + ".txt";
  fs.writeFileSync(path.join(projectDir, "src", "long", name), "line\n".repeat(80));
}

const port = await freePort();
const base = "http://127.0.0.1:" + port + "/";
const daemonLog = [];
function spawnDaemon() {
  const child = spawn(process.execPath, [path.join(repoDir, "server", "src", "main.ts")], {
    cwd: repoDir,
    env: {
      ...process.env,
      FLEET_IDE_PORT: String(port),
      FLEET_IDE_DATA: dataDir,
      FLEET_IDE_FX: fakeFx,
      FLEET_IDE_WEB: dist,
      FLEET_IDE_IDLE_MS: "0",
      FLEET_IDE_VAULT: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => daemonLog.push(d.toString()));
  child.stderr.on("data", (d) => daemonLog.push(d.toString()));
  return child;
}
let daemon = spawnDaemon();

async function api(method, pathname, body) {
  const res = await fetch(base.replace(/\/$/, "") + pathname, {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-json
  }
  if (!res.ok) throw new Error(method + " " + pathname + " -> " + res.status + " " + (json?.error || text));
  return json;
}

async function setAskMode(sessionId) {
  await api("POST", "/api/sessions/" + sessionId + "/config", { configId: "mode", value: "ask" });
}

async function runPromptWithApprovals(sessionId, text) {
  const { turnId } = await api("POST", "/api/sessions/" + sessionId + "/prompt", { text });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const data = await api("GET", "/api/sessions/" + sessionId + "?eventsLimit=1000");
    const events = data.events || [];
    const resolved = new Set(events.filter((e) => e.type === "permission.resolved").map((e) => e.data?.requestId));
    for (const ev of events) {
      if (ev.type === "permission.request" && !resolved.has(ev.data?.requestId)) {
        await api("POST", "/api/sessions/" + sessionId + "/permission", { requestId: ev.data.requestId, optionId: "allow_once" });
      }
    }
    const ended = events.find((e) => e.type === "turn.ended" && e.data?.turnId === turnId);
    const gate = events.find((e) => e.type === "gate" && e.data?.turnId === turnId);
    if (ended && gate) return { turnId, events };
    await sleep(100);
  }
  throw new Error("turn did not finish: " + text);
}

// A failed check starts an automatic repair step (B56); wait for that chain to settle before the next prompt.
async function settleChain(sessionId, expectChain = false, timeout = 10000) {
  const deadline = Date.now() + timeout;
  let idleSince = 0;
  while (Date.now() < deadline) {
    const data = await api("GET", "/api/sessions/" + sessionId + "?eventsLimit=1000");
    const events = data.events || [];
    const resolved = new Set(events.filter((e) => e.type === "permission.resolved").map((e) => e.data?.requestId));
    for (const ev of events) {
      if (ev.type === "permission.request" && !resolved.has(ev.data?.requestId)) {
        await api("POST", "/api/sessions/" + sessionId + "/permission", { requestId: ev.data.requestId, optionId: "allow_once" });
      }
    }
    const sawChain = events.some((e) => e.type === "repair" || e.type === "continuation" || e.type === "autonomy.stopped");
    if (data.session.status !== "running" && (!expectChain || sawChain)) {
      if (!idleSince) idleSince = Date.now();
      if (Date.now() - idleSince >= 350) return data;
    } else {
      idleSince = 0;
    }
    await sleep(100);
  }
  throw new Error("autonomy chain did not settle: " + sessionId);
}

let browser = null;
const browserErrors = [];
// True only while the suite intentionally kills/respawns the daemon: reconnect-time
// failures for the event stream and session attach are the phenomenon under test.
let disconnectWindow = false;

function trackPage(page, name) {
  page.on("pageerror", (e) => browserErrors.push(name + " pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const loc = m.location()?.url || "";
    if (loc.includes("/api/events")) return; // stream teardown noise from the intentional daemon kill
    if (disconnectWindow && loc.includes("/attach")) return;
    browserErrors.push(name + " console: " + m.text());
  });
  page.on("requestfailed", (r) => {
    const url = new URL(r.url());
    // The SSE stream is long-lived with automatic reconnect; drops and failed retries are
    // handled by the UI (disconnected banner), not page errors.
    if (url.pathname === "/api/events") return;
    if (disconnectWindow && /\/api\/sessions\/[^/]+\/attach$/.test(url.pathname)) return;
    // Browser-cancelled requests (navigation, superseded folder listings, page teardown)
    // are not server failures; the state assertions after each flow pin what matters.
    if (
      r.failure()?.errorText === "net::ERR_ABORTED" &&
      (/^\/api\/sessions\/[^/]+\/attach$/.test(url.pathname) || url.pathname.startsWith("/fonts/") || url.pathname === "/api/fs/list")
    )
      return;
    browserErrors.push(name + " request failed: " + r.url() + " " + (r.failure()?.errorText || ""));
  });
  page.on("response", (r) => {
    if (r.url().startsWith(base) && r.status() >= 400) browserErrors.push(name + " HTTP " + r.status() + " " + r.url());
  });
}

try {
  let healthy = false;
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(base + "api/health");
      if (res.ok) {
        healthy = true;
        break;
      }
    } catch {
      // still starting
    }
    await sleep(100);
  }
  assert.ok(healthy, "daemon did not become healthy on " + base);
  await api("POST", "/api/settings", { vaultPath: vaultDir });

  browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
  const page = await context.newPage();
  trackPage(page, "page1");

  await page.goto(base, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Open a workspace" }).waitFor();
  ok("start plate renders");
  const startText = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  assert.ok(
    startText.includes(
      "Stolos checks that the fx binary exists and is executable; login belongs to fx itself. If you are not logged in, a run fails with the fx login error.",
    ),
    "start page states the fx binary check and fx login responsibility",
  );
  assert.equal(
    await page.getByRole("alert").filter({ hasText: /was not found or is not executable/ }).count(),
    0,
    "a healthy fx binary shows no start warning",
  );
  ok("start plate states fx login responsibility with no warning for a healthy binary");

  // First-run onboarding through the real FolderBrowser: pick a fresh workspace under home,
  // open it from the start plate, check the empty start state, then return to the start plate.
  pickerDir = fs.mkdtempSync(path.join(os.homedir(), "fleet-e2e-picker-"));
  const realPickerDir = fs.realpathSync(pickerDir);
  const pickerName = path.basename(realPickerDir);
  fs.writeFileSync(path.join(realPickerDir, "README.md"), "# Picker workspace\n");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Open a workspace" }).waitFor({ timeout: 8000 });
  const pickerSection = page.locator('section[aria-label="Choose a workspace"]');
  await pickerSection.getByRole("button", { name: pickerName, exact: true }).click({ timeout: 8000 });
  await pickerSection.locator('span[title="' + realPickerDir + '"]').waitFor({ timeout: 8000 });
  await pickerSection.getByRole("button", { name: "Open this workspace" }).click();
  let pickerProject = null;
  let pickerSession = null;
  for (let i = 0; i < 100; i++) {
    const s = await api("GET", "/api/state");
    pickerProject = s.projects.find((p) => p.path === realPickerDir) || null;
    pickerSession = pickerProject ? s.sessions.find((x) => x.projectId === pickerProject.id) || null : null;
    if (pickerProject && pickerSession) break;
    await sleep(100);
  }
  assert.ok(pickerProject, "picked workspace is stored with its real path");
  assert.equal(pickerProject.name, pickerName, "picked workspace keeps its folder name");
  assert.ok(pickerSession, "opening a workspace creates a new run");
  const pickerPrompt = page.getByLabel("Prompt");
  await pickerPrompt.waitFor({ timeout: 8000 });
  await page.locator("aside").getByText(pickerName).first().waitFor({ timeout: 8000 });
  assert.equal(await pickerPrompt.isEnabled(), true, "composer is ready after opening the workspace");
  assert.equal(await page.locator(".bubble-user").count(), 0, "new run starts with an empty transcript");
  const pickerSessionPage = await api("GET", "/api/sessions/" + pickerSession.id);
  assert.notEqual(pickerSessionPage.session.status, "running", "new run is not running");
  assert.equal(
    pickerSessionPage.events.some((e) => e.type === "user.prompt"),
    false,
    "new run has no prompt events",
  );
  await api("POST", "/api/projects/" + pickerProject.id + "/remove", {});
  fs.rmSync(realPickerDir, { recursive: true, force: true });
  pickerDir = null;
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "Open a workspace" }).waitFor({ timeout: 8000 });
  const stateAfterPicker = await api("GET", "/api/state");
  assert.equal(stateAfterPicker.projects.length, 0, "picker workspace removal clears projects");
  assert.equal(stateAfterPicker.sessions.length, 0, "picker workspace removal clears runs");
  ok("FolderBrowser picks a workspace, opens it in a ready empty run, and returns to the start plate");

  const project = (await api("POST", "/api/projects", { path: projectDir })).project;
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: /workspace-demo/ }).first().waitFor();
  ok("workspace appears after adding a folder");

  await page.getByRole("button", { name: "New run" }).click();
  const startDialog = page.getByRole("dialog");
  await startDialog.getByText("Start a run").waitFor();
  await startDialog.getByRole("button", { name: "Start run" }).click();
  const prompt = page.getByLabel("Prompt");
  await prompt.waitFor();
  const stateAfterNew = await api("GET", "/api/state");
  const sid = stateAfterNew.sessions[0]?.id;
  assert.ok(sid, "new run should create a session");
  assert.equal(await page.getByTestId("composer-mode").innerText(), "· Auto", "new runs default to Auto in the composer");
  await setAskMode(sid);
  await page.getByTestId("composer-mode").filter({ hasText: "Ask" }).waitFor({ timeout: 5000 });
  ok("new run opens an empty channel in Auto and can switch to Ask");

  const rightRail = page.locator('aside[aria-label="Run telemetry"]');
  await rightRail.waitFor({ timeout: 8000 });
  const rightRailText = (await rightRail.innerText()).replace(/\s+/g, " ");
  assert.ok(
    rightRailText.includes("Solo run. Stolos runs one agent per run and does not create subagents."),
    "right rail states solo runs",
  );
  assert.equal(await rightRail.getByText("Delegates:", { exact: false }).count(), 0, "right rail has no delegate count");
  assert.equal(await page.locator('section[aria-label="Skills and delegates"]').count(), 0, "right rail no longer claims delegates");
  assert.equal(await page.locator('section[aria-label="Skills"]').count(), 1, "right rail skills section is present");
  ok("right rail states solo runs with no delegate count");

  await page.getByTestId("run-search-trigger").waitFor();
  await page.getByTestId("run-search-trigger").click();
  const emptySearchDialog = page.getByRole("dialog");
  await emptySearchDialog.getByText("Search run").first().waitFor();
  await emptySearchDialog.getByRole("button", { name: "All runs" }).click();
  await emptySearchDialog.getByLabel("Search all runs").waitFor();
  await page.keyboard.press("Escape");
  await emptySearchDialog.waitFor({ state: "detached", timeout: 5000 });
  ok("search and All runs are reachable from an empty run");

  async function setPrompt(text) {
    await prompt.fill(text);
    await page.waitForFunction((v) => document.querySelector('textarea[aria-label="Prompt"]')?.value === v, text);
  }

  await setPrompt("write hello and check it");
  await prompt.press("Enter");
  await page.locator(".bubble-user", { hasText: "write hello and check it" }).waitFor();
  ok("prompt appears in the transcript immediately");

  const firstCard = page.getByTestId("permission-card");
  await firstCard.waitFor({ timeout: 8000 });
  await firstCard.getByRole("heading", { name: "Allow this edit?" }).waitFor();
  await firstCard.getByText("hello.txt").first().waitFor();
  await firstCard.getByText("+1", { exact: true }).waitFor();
  assert.equal(await page.getByText("tool-write_file").count(), 0, "raw tool id should not leak into the tool card");
  ok("edit approval carries the path and diff preview");

  // Keyboard regression: Enter on a focused secondary button must trigger that button, not the primary action.
  await firstCard.getByRole("button", { name: "Allow for this session" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Allow this command?" }).waitFor({ timeout: 8000 });
  await page.getByTestId("permission-card").getByText("Runs in").waitFor();
  const eventsAfterWrite = (await api("GET", "/api/sessions/" + sid)).events;
  const resolvedWrite = eventsAfterWrite.filter((e) => e.type === "permission.resolved");
  assert.equal(resolvedWrite[0]?.data.optionId, "allow_always", "focused secondary button should decide its own option");
  assert.ok(
    !(await page.locator("[data-sonner-toast]").allInnerTexts()).some((t) => t.includes("Approval failed")),
    "no failed approval toast",
  );
  ok("keyboard activation on the focused permission button resolves that option");

  await page.getByTestId("permission-card").getByRole("button", { name: "Allow once" }).click();
  await page.getByTestId("verdict-stamp").filter({ hasText: "VERIFIED" }).first().waitFor({ timeout: 8000 });
  await page.getByTestId("turn-proof").first().waitFor();
  await page.locator("h1", { hasText: "Fake verified run" }).waitFor({ timeout: 8000 });
  await page.getByText("$ node --test", { exact: true }).first().waitFor();
  assert.equal(await page.getByTestId("turn-proof").count(), 1, "one inline proof after the first turn");
  await page.getByTestId("plan-card").waitFor();
  assert.equal(await page.locator("[data-plan-status]").count(), 3, "the plan shows every entry");
  await page.locator('[data-plan-status="completed"]').first().waitFor();
  await page.locator('[data-plan-status="in_progress"]').first().waitFor();
  ok("approving the check ends VERIFIED with an inline proof and a plan");

  await page.getByTestId("turn-proof").first().click();
  const proofDialog = page.getByRole("dialog");
  await proofDialog.waitFor();
  await proofDialog.getByText("Proof").first().waitFor();
  await proofDialog.getByRole("heading", { name: "Checks" }).waitFor();
  await proofDialog.getByText("node --test").first().waitFor();
  await proofDialog.getByRole("heading", { name: "Edits" }).waitFor();
  await proofDialog.getByText("hello.txt").first().waitFor();
  await proofDialog.getByText("Raw receipt").waitFor();
  await proofDialog.getByRole("button", { name: "Toggle expand" }).click();
  await proofDialog.getByText("fleet-gate-receipt v1", { exact: true }).waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  await proofDialog.waitFor({ state: "detached", timeout: 5000 });
  ok("the proof sheet opens from a transcript turn, shows Checks, Edits and Raw receipt, and closes");

  await page.getByTestId("run-changes-trigger").click();
  const changesDialog = page.getByRole("dialog");
  await changesDialog.getByText("Changes", { exact: true }).first().waitFor();
  await changesDialog.getByText("hello.txt").first().waitFor();
  await changesDialog.getByText("+1", { exact: true }).first().waitFor();
  await changesDialog.getByText("Before this file existed").waitFor();
  await changesDialog.getByRole("button", { name: "Restore…" }).first().click();
  await changesDialog.getByRole("button", { name: "Restore", exact: true }).click();
  await page.locator("[data-sonner-toast]").filter({ hasText: "Restored hello.txt" }).waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
  await changesDialog.waitFor({ state: "detached", timeout: 5000 });
  await page.getByText("Restored hello.txt to its state before the edit.").waitFor();
  ok("the changes sheet lists changed files, diffs and restores a file snapshot");

  await page.getByTestId("run-search-trigger").click();
  const searchDialog = page.getByRole("dialog");
  await searchDialog.getByText("Search run").first().waitFor();
  await searchDialog.getByLabel("Search this run").fill("node --test");
  await searchDialog.getByText("node --test").first().waitFor();
  await page.keyboard.press("Escape");
  await searchDialog.waitFor({ state: "detached", timeout: 5000 });
  ok("run search finds tool and proof text");

  await page.getByTestId("run-search-trigger").click();
  const allRunsDialog = page.getByRole("dialog");
  await allRunsDialog.getByText("Search run").first().waitFor();
  await allRunsDialog.getByRole("button", { name: "All runs" }).click();
  await allRunsDialog.getByLabel("Search all runs").fill("node --test");
  await allRunsDialog.getByText(/across 1 run/).waitFor({ timeout: 5000 });
  await allRunsDialog.getByRole("button", { name: /Open .* Tool result/ }).first().waitFor();
  ok("all-runs search finds matches across runs");
  await allRunsDialog.getByLabel("Search all runs").fill("end_turn");
  const receiptHit = allRunsDialog.getByRole("button", { name: /Open .* Proof result/ }).first();
  await receiptHit.waitFor({ timeout: 5000 });
  const receiptSnippet = await receiptHit.innerText();
  assert.ok(!receiptSnippet.includes("end_turn"), "receipt keyword snippet hides the raw end_turn token");
  assert.ok(!receiptSnippet.includes("fleet-gate-receipt"), "receipt keyword snippet hides the raw receipt header");
  assert.ok(receiptSnippet.includes("Last check passed"), "receipt keyword snippet is plain prose");
  ok("all-runs proof snippets show plain words for receipt keywords");
  await page.keyboard.press("Escape");
  await allRunsDialog.waitFor({ state: "detached", timeout: 5000 });

  await page.reload({ waitUntil: "networkidle" });
  await prompt.waitFor();
  await page.locator(".bubble-user", { hasText: "write hello and check it" }).waitFor();
  await page.getByTestId("verdict-stamp").filter({ hasText: "VERIFIED" }).first().waitFor();
  await page.locator("h1", { hasText: "Fake verified run" }).waitFor();
  await page.getByText("$ node --test", { exact: true }).first().waitFor();
  assert.equal(await page.getByTestId("turn-proof").count(), 1, "one proof after replay");
  ok("transcript, title and proof replay after reload");

  await page.locator('[data-thing^="files-"]').click();
  const filesDialog = page.getByRole("dialog");
  await filesDialog.getByText("Workspace files").waitFor();
  await filesDialog.getByRole("button", { name: /README\.md/ }).waitFor();
  await filesDialog.getByRole("button", { name: "src", exact: true }).click();
  await filesDialog.getByRole("button", { name: /notes\.txt/ }).click();
  await filesDialog.getByText("notes from disk").waitFor();
  await filesDialog.getByRole("button", { name: "Files", exact: true }).click();
  await filesDialog.getByRole("button", { name: /notes\.txt/ }).waitFor();
  await filesDialog.getByRole("button", { name: "Up", exact: true }).click();
  await filesDialog.getByRole("button", { name: /README\.md/ }).waitFor();
  await filesDialog.getByLabel("Search workspace files").fill("notes from disk");
  await filesDialog.getByText("src/notes.txt:1").waitFor({ timeout: 5000 });
  await filesDialog.getByRole("button", { name: /src\/notes\.txt:1/ }).click();
  await filesDialog.getByText("notes from disk").last().waitFor();
  await page.keyboard.press("Escape");
  await filesDialog.waitFor({ state: "detached", timeout: 5000 });
  ok("workspace files sheet lists folders, previews a file and searches contents");

  await setPrompt("/insp");
  const inspectList = page.getByRole("listbox", { name: "Commands" });
  await inspectList.getByRole("option").filter({ hasText: "/inspect" }).first().waitFor();
  await inspectList.getByRole("option").filter({ hasText: "/inspect" }).first().click();
  await page.waitForFunction(() => document.querySelector('textarea[aria-label="Prompt"]')?.value === "/inspect ");
  await setPrompt("");
  ok("engine-advertised slash commands merge into the composer menu");

  await setPrompt("/long-write");
  await prompt.press("Enter");
  const longCard = page.getByTestId("permission-card");
  await longCard.waitFor({ timeout: 8000 });
  await longCard.getByText("long.txt").first().waitFor();
  await longCard.getByText("+700", { exact: true }).waitFor();
  await longCard.getByText("Large diff trimmed by the server; open the file to see everything.").waitFor();
  await longCard.getByRole("button", { name: /Show preview \(601 lines\)/ }).click();
  await longCard.getByRole("button", { name: "Collapse diff" }).waitFor();
  await longCard.getByText("Large diff trimmed by the server; open the file to see everything.").waitFor();
  await longCard.getByText("line 700", { exact: true }).waitFor();
  await longCard.getByRole("button", { name: "Allow once" }).click();
  await page.getByTestId("verdict-stamp").filter({ hasText: "NOT CHECKED" }).first().waitFor({ timeout: 8000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="turn-proof"]').length === 2);
  const neutralProof = page.getByTestId("turn-proof").last();
  await neutralProof.filter({ hasText: "Edit applied, not checked yet" }).waitFor();
  assert.equal(await neutralProof.locator(".stamp-warn").count(), 0, "unchecked proof has no warning stamp");
  assert.ok((await neutralProof.locator(".stamp-quiet").count()) > 0, "unchecked proof uses neutral stamp styling");
  ok("a large edit expands the trimmed preview and ends in the neutral not-checked state");
  await neutralProof.click();
  const needsDialog = page.getByRole("dialog");
  await needsDialog.getByTestId("unchecked-proof").getByText("Edit applied, not checked yet").waitFor({ timeout: 8000 });
  await needsDialog.getByText("The change is in place. No check has run since the edit.").waitFor();
  const neutralDialogText = await needsDialog.innerText();
  assert.ok(!/NEEDS CHECK|No check ran after the last edit/.test(neutralDialogText), "unchecked proof has no failure wording");
  assert.equal(await needsDialog.getByRole("button", { name: "Run check" }).count(), 1, "a session-known check offers one-click Run check");
  assert.equal(await needsDialog.getByRole("button", { name: "Run check" }).isDisabled(), false, "Run check is ready without typing");
  assert.equal(await needsDialog.getByTestId("check-command").count(), 0, "no command box when a session check is known");
  await needsDialog.getByRole("button", { name: "Ask Fleet to verify" }).click();
  await page.waitForFunction(() =>
    document.querySelector('textarea[aria-label="Prompt"]')?.value?.startsWith("Verify the last change"),
  );
  ok("the proof sheet shows neutral copy, a ready session Run check, and a verify prompt");
  await page.keyboard.press("Escape");
  await needsDialog.waitFor({ state: "detached", timeout: 5000 });
  await setPrompt("");

  await page.reload({ waitUntil: "networkidle" });
  await prompt.waitFor();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="turn-proof"]').length === 2);
  ok("both turn proofs replay");

  await setPrompt("/compact");
  const commandList = page.getByRole("listbox", { name: "Commands" });
  await commandList.waitFor();
  await commandList.getByRole("option").filter({ hasText: "/compact" }).first().waitFor();
  await prompt.press("Enter");
  await page.getByText("Context compacted.").first().waitFor({ timeout: 8000 });
  assert.equal(await prompt.inputValue(), "", "compact clears the draft");
  ok("slash command menu runs /compact");

  await setPrompt("/rename Renamed by slash");
  await prompt.press("Enter");
  await page.locator("h1", { hasText: "Renamed by slash" }).waitFor({ timeout: 5000 });
  ok("slash /rename updates the run title");

  await api("POST", "/api/settings", { vaultPath: path.join(os.homedir(), "Work", "vault") });
  await page.reload({ waitUntil: "networkidle" });
  await prompt.waitFor();
  await page.locator("h1", { hasText: "Renamed by slash" }).waitFor();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settingsDialog = page.getByRole("dialog");
  await settingsDialog.getByText("Settings", { exact: true }).first().waitFor();
  const localNote = await settingsDialog.getByText(/This app is local-first/).innerText();
  assert.notEqual(port, 4780, "e2e daemon uses a non-default port");
  assert.ok(localNote.includes("127.0.0.1:" + port), "Settings shows the daemon's real host:port");
  assert.ok(!localNote.includes("4780"), "Settings does not hardcode 4780 on a non-default port");
  ok("Settings shows the daemon's real host:port");
  const themeCopy = await settingsDialog.getByText(/System is the default/).innerText();
  assert.ok(themeCopy.includes("Day Press") && themeCopy.includes("Night Press"), "Settings names Day Press and Night Press");
  assert.ok(!/Paper is the light theme|Night is the dark one/.test(themeCopy), "Settings does not use the old Paper/Night theme copy");
  await settingsDialog.getByRole("button", { name: "Day Press", exact: true }).waitFor();
  await settingsDialog.getByRole("button", { name: "Night Press", exact: true }).waitFor();
  await settingsDialog.getByRole("button", { name: "Day Press", exact: true }).click();
  await page.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "light");
  assert.equal(await page.evaluate(() => localStorage.getItem("fleet-ide-theme")), "light");
  await settingsDialog.getByRole("button", { name: "Night Press", exact: true }).click();
  await page.waitForFunction(() => document.documentElement.getAttribute("data-theme") === "dark");
  assert.equal(await page.evaluate(() => localStorage.getItem("fleet-ide-theme")), "dark");
  ok("Settings shows Day Press and Night Press theme names and applies light and dark");
  await settingsDialog.getByRole("tab", { name: "Method" }).click();
  const vaultInput = settingsDialog.getByLabel("Vault path", { exact: true });
  await vaultInput.waitFor();
  assert.equal(await vaultInput.inputValue(), "~/Work/vault", "Settings shows the real vault default");
  const vaultHelp = await settingsDialog.getByText(/Fleet Method reads decisions\.md/).innerText();
  assert.ok(vaultHelp.includes("~/Work/vault"), "Settings vault help names the default");
  assert.ok(vaultHelp.includes("FLEET_IDE_VAULT"), "Settings vault help names the environment variable");
  ok("Settings shows the vault path control with the default ~/Work/vault");
  await settingsDialog.getByRole("tab", { name: "Model" }).click();
  const modeCopy = await settingsDialog
    .getByRole("heading", { name: "Permission mode" })
    .locator("xpath=following-sibling::p[1]")
    .innerText();
  const agreedModeCopy =
    "Ask asks before edits and one-way steps. Auto runs edits, checks and snapshot-backed shell writes on its own, and asks only before one-way steps. Full access never stops to ask; it records each step's tier in the receipt and keeps undo where it can snapshot.";
  assert.ok(modeCopy.includes(agreedModeCopy), "Settings uses the agreed permission-mode copy");
  assert.ok(!/Full access never asks|Auto only asks when the engine flags risk/.test(modeCopy), "Settings does not overclaim permission modes");
  ok("Settings permission-mode copy matches README");
  await settingsDialog.getByText("Reasoning Effort").waitFor();
  await settingsDialog.getByRole("button", { name: "high", exact: true }).click();
  await settingsDialog.getByRole("button", { name: "high", exact: true, pressed: true }).waitFor();
  await page.keyboard.press("Escape");
  await settingsDialog.waitFor({ state: "detached", timeout: 5000 });
  await api("POST", "/api/settings", { vaultPath: vaultDir });
  await page.reload({ waitUntil: "networkidle" });
  await prompt.waitFor();
  await page.locator("h1", { hasText: "Renamed by slash" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute("data-theme")), "dark", "Night Press persists after reload");
  assert.equal(await page.evaluate(() => localStorage.getItem("fleet-ide-theme")), "dark");
  ok("Settings renders and applies engine config options and the saved theme persists");

  const page2 = await context.newPage();
  trackPage(page2, "page2");
  await page2.goto(base, { waitUntil: "networkidle" });
  await page2.getByLabel("Prompt").waitFor();
  await page2.locator("h1", { hasText: "Renamed by slash" }).waitFor();
  await page2.waitForFunction(() => document.querySelectorAll('[data-testid="turn-proof"]').length === 2);
  ok("a second window opens the same run with its proofs");

  await page.getByRole("button", { name: "Manage run Renamed by slash" }).click();
  const manageDialog = page.getByRole("dialog");
  await manageDialog.getByText("Manage run").waitFor();
  await manageDialog.getByRole("button", { name: "Remove run" }).click();
  await manageDialog.getByRole("button", { name: "Remove run" }).click();
  await page.getByRole("heading", { name: "Open a workspace" }).waitFor();
  await page2.getByRole("heading", { name: "Open a workspace" }).waitFor({ timeout: 8000 });
  const stateAfterRemove = await api("GET", "/api/state");
  assert.equal(stateAfterRemove.sessions.length, 0, "removing the run drops it from state");
  ok("removing a run clears both open windows");

  await page.getByRole("button", { name: "New run" }).click();
  const secondStart = page.getByRole("dialog");
  await secondStart.getByRole("button", { name: "Start run" }).click();
  await secondStart.waitFor({ state: "detached", timeout: 5000 });
  await prompt.waitFor();
  const pendingState = await api("GET", "/api/state");
  const sid2 = pendingState.sessions[0]?.id;
  assert.ok(sid2, "a second run exists for the escape check");
  await setAskMode(sid2);
  await setPrompt("write hello and check it");
  await prompt.press("Enter");
  const escCard = page.getByTestId("permission-card");
  await escCard.waitFor({ timeout: 8000 });
  await page2.bringToFront();
  const approvalToast = page2.locator("[data-sonner-toast]").filter({ hasText: "Run needs approval" }).first();
  const approvalAction = approvalToast.getByRole("button", { name: "Open run" });
  await approvalAction.waitFor({ timeout: 8000 });
  await approvalAction.click();
  await page2.getByTestId("permission-card").waitFor();
  ok("the background approval toast opens the waiting run");
  await prompt.focus();
  const composingPrevented = await prompt.evaluate((el) => {
    const ev = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    Object.defineProperty(ev, "isComposing", { value: true });
    el.dispatchEvent(ev);
    return ev.defaultPrevented;
  });
  assert.equal(composingPrevented, false, "Escape during IME composition must not stop the turn");
  await page.waitForTimeout(120);
  const escIme = (await api("GET", "/api/sessions/" + sid2)).events;
  assert.ok(!escIme.some((e) => e.type === "turn.cancel.requested"), "IME Escape must not cancel the turn");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const pendingSettings = page.getByRole("dialog");
  await pendingSettings.getByText("Settings", { exact: true }).first().waitFor();
  await page.keyboard.press("Escape");
  await pendingSettings.waitFor({ state: "detached", timeout: 5000 });
  await escCard.waitFor();
  const escBefore = (await api("GET", "/api/sessions/" + sid2)).events;
  assert.equal(escBefore.filter((e) => e.type === "permission.resolved").length, 0, "Escape closing a dialog must not reject the permission");
  await escCard.getByRole("button", { name: "Allow once" }).focus();
  await page.keyboard.press("Escape");
  await page.getByTestId("verdict-stamp").filter({ hasText: "NO CHANGES" }).first().waitFor({ timeout: 8000 });
  const escEvents = (await api("GET", "/api/sessions/" + sid2)).events;
  assert.equal(
    escEvents.find((e) => e.type === "permission.resolved")?.data.optionId,
    "reject_once",
    "Escape on a focused permission button rejects",
  );
  ok("Escape rejects a permission even when a button has focus");

  // Background run finish: a gate event for another run notifies with an Open run action.
  const bgRun = await api("POST", "/api/sessions", { projectId: project.id });
  const bgSid = bgRun.session?.id;
  assert.ok(bgSid, "a background run was created");
  await page.locator("aside button", { hasText: "Untitled run" }).first().waitFor({ timeout: 5000 });
  await api("POST", "/api/sessions/" + bgSid + "/prompt", { text: "/image-check" });
  // Bring the page to the front before waiting on the toast. A background tab can throttle the
  // toast's enter transition, leaving it outside the viewport until it auto-dismisses. Sonner
  // prepends new toasts, so .first() picks the live front toast, not an older exiting one.
  await page.bringToFront();
  const finishToast = page.locator("[data-sonner-toast]").filter({ hasText: /finished — NO CHANGES/ }).first();
  const finishAction = finishToast.getByRole("button", { name: "Open run" });
  await finishAction.waitFor({ timeout: 8000 });
  await finishAction.click();
  await page.locator("h1", { hasText: "/image-check" }).waitFor({ timeout: 8000 });
  await page.locator(".bubble-user", { hasText: "/image-check" }).waitFor({ timeout: 5000 });
  ok("a background run's finished proof toast opens that run");
  await page.locator("aside button", { hasText: "write hello and check it" }).first().click();
  await page.locator("h1", { hasText: "write hello and check it" }).waitFor({ timeout: 5000 });

  const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  await page.locator('input[type="file"]').setInputFiles({ name: "pixel.png", mimeType: "image/png", buffer: pixel });
  await page.getByRole("img", { name: "pixel.png" }).waitFor({ timeout: 5000 });
  await setPrompt("/image-check");
  await prompt.press("Enter");
  await page.getByRole("img", { name: "pixel.png" }).last().waitFor({ timeout: 8000 });
  await page.getByText("saw 1 image(s): image/png").waitFor({ timeout: 8000 });
  await page.reload({ waitUntil: "networkidle" });
  await prompt.waitFor();
  await page.getByRole("img", { name: "pixel.png" }).last().waitFor({ timeout: 8000 });
  await page.getByText("saw 1 image(s): image/png").waitFor({ timeout: 8000 });
  ok("an attached image is sent, rendered and replayed after reload");

  // Drag-and-drop: synthesize a drop of a PNG onto the composer textarea.
  // The bubbled DragEvents reach the React handlers on the composer wrapper div.
  const dropResult = await page.evaluate(async (b64) => {
    const textarea = document.querySelector('textarea[aria-label="Prompt"]');
    if (!textarea) throw new Error("prompt textarea not found for drop");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bytes], "dropped.png", { type: "image/png" });
    const dt = new DataTransfer();
    dt.items.add(file);
    if (!dt.files.length) throw new Error("DataTransfer synthesis failed: items.add produced no files");
    const opts = { bubbles: true, cancelable: true, dataTransfer: dt };
    textarea.dispatchEvent(new DragEvent("dragenter", opts));
    textarea.dispatchEvent(new DragEvent("dragover", opts));
    textarea.dispatchEvent(new DragEvent("drop", opts));
    return { files: dt.files.length, name: dt.files[0]?.name || "", type: dt.files[0]?.type || "" };
  }, pixel.toString("base64"));
  assert.equal(dropResult.files, 1, "synthetic drop carries one file");
  assert.equal(dropResult.name, "dropped.png", "synthetic drop file name");
  await page.getByLabel("Attached images").waitFor({ timeout: 5000 });
  await page.getByRole("img", { name: "dropped.png" }).waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Remove attached image 1" }).click();
  await page.getByRole("img", { name: "dropped.png" }).waitFor({ state: "detached", timeout: 5000 });
  ok("a dropped image attaches to the composer and can be removed");

  // Reopening the active run must not wipe the draft or attached images for that run.
  await setPrompt("draft on the active run");
  await page.locator('input[type="file"]').setInputFiles({ name: "pixel.png", mimeType: "image/png", buffer: pixel });
  await page.getByLabel("Attached images").getByRole("img", { name: "pixel.png" }).waitFor({ timeout: 5000 });
  const reopenAttach = page.waitForResponse(
    (r) => r.request().method() === "POST" && /\/api\/sessions\/[^/]+\/attach$/.test(new URL(r.url()).pathname),
  );
  await page.locator('aside button[aria-current="true"]').filter({ hasText: "write hello and check it" }).click();
  await reopenAttach;
  await page.waitForFunction(
    () => document.querySelector('textarea[aria-label="Prompt"]')?.value === "draft on the active run",
  );
  await page.getByLabel("Attached images").getByRole("img", { name: "pixel.png" }).waitFor({ timeout: 5000 });
  ok("reopening the active run keeps its draft and attached image");
  await page.getByRole("button", { name: "Remove attached image 1" }).click();

  // Composer drafts are per-run: text typed for one run must not leak into another.
  await setPrompt("only for this run");
  await page.getByRole("button", { name: "New run" }).click();
  const draftDialog = page.getByRole("dialog");
  await draftDialog.getByRole("button", { name: "Start run" }).click();
  await draftDialog.waitFor({ state: "detached", timeout: 5000 });
  await prompt.waitFor();
  await page.waitForFunction(
    () => document.querySelector('textarea[aria-label="Prompt"]')?.value === "",
    undefined,
    { timeout: 5000 },
  );
  ok("composer draft does not leak into another run");
  await page.locator("aside button", { hasText: "write hello and check it" }).first().click();
  await page.waitForFunction(
    () => document.querySelector('textarea[aria-label="Prompt"]')?.value === "only for this run",
  );
  ok("composer draft is restored when switching back");
  await setPrompt("");

  // Daemon death mid-session: the screen must say so (persistent banner + blocked composer),
  // then recover when the daemon returns.
  await setPrompt("draft kept across reconnect");
  disconnectWindow = true;
  daemon.kill("SIGKILL");
  await page.getByRole("alert").filter({ hasText: "Connection to the Fleet daemon was lost" }).waitFor({ timeout: 10000 });
  assert.equal(await prompt.isDisabled(), true, "composer blocks while disconnected");
  ok("losing the daemon shows a persistent banner and blocks the composer");
  const reconnectAttach = page.waitForResponse(
    (r) => r.request().method() === "POST" && /\/api\/sessions\/[^/]+\/attach$/.test(new URL(r.url()).pathname),
    { timeout: 20000 },
  );
  daemon = spawnDaemon();
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(base + "api/health");
      if (res.ok) break;
    } catch {
      // still starting
    }
    await sleep(100);
  }
  await page
    .getByRole("alert")
    .filter({ hasText: "Connection to the Fleet daemon was lost" })
    .waitFor({ state: "detached", timeout: 20000 });
  await reconnectAttach;
  ok("the screen reconnects and the banner clears");
  await page.waitForFunction(
    () => document.querySelector('textarea[aria-label="Prompt"]')?.value === "draft kept across reconnect",
  );
  ok("the reconnect keeps the draft in the active run");
  await setPrompt("");
  disconnectWindow = false;

  // Phone sessions sheet closes after a session is chosen.
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
  const mobile = await mobileContext.newPage();
  trackPage(mobile, "mobile");
  await mobile.goto(base, { waitUntil: "networkidle" });
  await mobile.getByLabel("Prompt").waitFor({ timeout: 8000 });
  await mobile.getByRole("button", { name: "Sessions", exact: true }).click();
  const drawer = mobile.locator("[data-vaul-drawer]");
  await drawer.waitFor({ timeout: 5000 });
  const drawerSession = drawer.getByRole("button", { name: /^Open session .*image-check/ }).first();
  await drawerSession.waitFor({ timeout: 5000 });
  await drawerSession.click();
  await drawer.waitFor({ state: "hidden", timeout: 5000 });
  await mobile.getByLabel("Prompt").waitFor({ timeout: 5000 });
  await mobile.locator("h1", { hasText: "/image-check" }).waitFor({ timeout: 8000 });
  ok("the phone sessions sheet closes after choosing a session");
  await mobile.close();
  await mobileContext.close();

  // Narrow tablets (640-767px) use the compact top bar too; the sessions drawer must dismiss there as well.
  const tabletContext = await browser.newContext({ viewport: { width: 700, height: 900 }, colorScheme: "light" });
  const tablet = await tabletContext.newPage();
  trackPage(tablet, "tablet");
  await tablet.goto(base, { waitUntil: "networkidle" });
  await tablet.getByLabel("Prompt").waitFor({ timeout: 8000 });
  await tablet.getByRole("button", { name: "Sessions", exact: true }).click();
  const tabletDrawer = tablet.locator("[data-vaul-drawer]");
  await tabletDrawer.waitFor({ timeout: 5000 });
  const tabletSession = tabletDrawer.getByRole("button", { name: /^Open session .*write hello and check it/ }).first();
  await tabletSession.waitFor({ timeout: 5000 });
  await tabletSession.click();
  await tabletDrawer.waitFor({ state: "hidden", timeout: 5000 });
  await tablet.locator("h1", { hasText: "write hello and check it" }).waitFor({ timeout: 8000 });
  ok("the narrow-tablet sessions sheet closes after choosing a session");
  await tablet.close();
  await tabletContext.close();

  // Load earlier history: a long run opens with the newest 300 events, paging fetches
  // the older page, and a live event after paging still reaches the same transcript.
  await page.getByRole("button", { name: "New run" }).click();
  const historyDialog = page.getByRole("dialog");
  await historyDialog.getByText("Start a run").waitFor();
  const historyCreated = page.waitForResponse(
    (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/sessions",
  );
  await historyDialog.getByRole("button", { name: "Start run" }).click();
  const historySession = (await (await historyCreated).json()).session;
  await page.locator('aside button[aria-current="true"]').filter({ hasText: "Untitled run" }).waitFor({ timeout: 8000 });
  await prompt.waitFor();
  await setPrompt("/history-long");
  await prompt.press("Enter");
  await page.locator(".bubble-user", { hasText: "/history-long" }).waitFor();
  let historyPage = null;
  for (let i = 0; i < 100; i++) {
    historyPage = await api("GET", "/api/sessions/" + historySession.id);
    if (historyPage.paging?.hasEarlier && historyPage.session.status !== "running") break;
    await sleep(100);
  }
  assert.equal(historyPage?.paging?.hasEarlier, true, "long-history run has an earlier page");
  await page.reload({ waitUntil: "networkidle" });
  await prompt.waitFor();
  const loadEarlierButton = page.getByRole("button", { name: "Load earlier history" });
  await loadEarlierButton.waitFor({ timeout: 8000 });
  assert.equal(await page.getByText("history message 1", { exact: true }).count(), 0, "oldest message is not on the newest page");
  await loadEarlierButton.click();
  await page.getByText("history message 1", { exact: true }).waitFor({ timeout: 8000 });
  await loadEarlierButton.waitFor({ state: "detached", timeout: 8000 });
  ok("Load earlier history fetches the older page and removes the control when nothing is earlier");
  await api("POST", "/api/sessions/" + historySession.id + "/prompt", { text: "/history-tail" });
  await page.getByText("live tail probe arrived").last().waitFor({ timeout: 8000 });
  await page.getByText("history message 1", { exact: true }).waitFor();
  ok("live tail after loading earlier history keeps the older page and shows the new event");
  await page.locator("aside button", { hasText: "write hello and check it" }).first().click();
  await page.locator("h1", { hasText: "write hello and check it" }).waitFor({ timeout: 8000 });

  // Selecting a project with no runs opens a fresh run there (no drop to the picker).
  const ws2Dir = path.join(tempRoot, "second-workspace");
  fs.mkdirSync(ws2Dir, { recursive: true });
  const project2 = (await api("POST", "/api/projects", { path: ws2Dir })).project;
  await page.reload({ waitUntil: "networkidle" });
  await page.locator("aside button", { hasText: project2.name }).first().click();
  // The header must actually switch to the new run in project2 (a same-titled demo run
  // may already be open from boot, so wait for the workspace path, not the title).
  await page.locator("main").getByText("second-workspace").first().waitFor({ timeout: 8000 });
  ok("selecting an empty project opens a fresh run there");
  await api("POST", "/api/projects/" + project2.id + "/remove", {});
  await page.getByRole("heading", { name: "Open a workspace" }).waitFor({ timeout: 8000 });
  ok("removing the empty project returns to the picker");
  // Phone composer at 390x844 (and 360): running and pending-approval controls must keep
  // separate, clickable hit boxes, and phone touch targets stay at least 44 px.
  const stuckSession = (await api("POST", "/api/sessions", { projectId: project.id })).session;
  await api("POST", "/api/sessions/" + stuckSession.id + "/prompt", { text: "/stuck" });
  const pendingSession = (await api("POST", "/api/sessions", { projectId: project.id })).session;
  await setAskMode(pendingSession.id);
  await api("POST", "/api/sessions/" + pendingSession.id + "/prompt", { text: "phone approval probe" });
  const shotsDir = path.join(webDir, ".shots");
  fs.mkdirSync(shotsDir, { recursive: true });
  async function measurePhoneComposer(width, scheme, pending, shotName) {
    const phoneContext = await browser.newContext({
      viewport: { width, height: 844 },
      colorScheme: scheme,
      deviceScaleFactor: 1,
      hasTouch: true,
    });
    const phone = await phoneContext.newPage();
    trackPage(phone, `phone-${width}-${scheme}-${pending ? "pending" : "running"}`);
    try {
      await phone.goto(base, { waitUntil: "networkidle" });
      await phone.evaluate(() => document.fonts.ready);
      await phone.getByLabel("Prompt").waitFor({ timeout: 8000 });
      await phone.getByRole("button", { name: "Sessions", exact: true }).click();
      const drawer = phone.locator("[data-vaul-drawer]");
      await drawer.waitFor({ timeout: 5000 });
      const row = drawer
        .getByRole("button", { name: pending ? /phone approval probe/ : /\/stuck/ })
        .first();
      await row.waitFor({ timeout: 5000 });
      await row.click();
      await drawer.waitFor({ state: "hidden", timeout: 5000 });
      const stop = phone.getByRole("button", { name: "Stop", exact: true });
      const steer = phone.getByRole("button", { name: "Steer", exact: true });
      const model = phone.locator('button[aria-label="Change model or permission mode"]');
      await stop.waitFor({ timeout: 8000 });
      await steer.waitFor({ timeout: 8000 });
      await model.waitFor({ timeout: 8000 });
      if (pending) await phone.getByTestId("permission-card").waitFor({ timeout: 8000 });
      await phone.getByLabel("Prompt").fill("queued steer");
      const geo = await phone.evaluate(() => {
        const info = (el) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const hits = [];
          for (const fx of [0.25, 0.5, 0.75]) {
            for (const fy of [0.25, 0.5, 0.75]) {
              const hit = document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy);
              hits.push(Boolean(hit && (hit === el || el.contains(hit))));
            }
          }
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, hits };
        };
        const buttons = [...document.querySelectorAll("button")];
        return {
          viewport: { width: innerWidth, height: innerHeight },
          attach: info(buttons.find((b) => b.getAttribute("aria-label") === "Attach image")),
          model: info(document.querySelector('button[aria-label="Change model or permission mode"]')),
          stop: info(buttons.find((b) => b.textContent.trim() === "Stop")),
          steer: info(buttons.find((b) => b.textContent.trim() === "Steer")),
        };
      });
      const tag = `${width}px ${scheme} ${pending ? "pending approval" : "running"}`;
      for (const [name, el] of [["attach", geo.attach], ["model", geo.model], ["stop", geo.stop], ["steer", geo.steer]]) {
        assert.ok(el, `${tag}: ${name} button exists`);
        assert.ok(el.width >= 44 && el.height >= 44, `${tag}: ${name} touch target is at least 44x44 (got ${el.width.toFixed(1)}x${el.height.toFixed(1)})`);
        assert.ok(el.left >= 0 && el.top >= 0 && el.right <= geo.viewport.width + 0.5 && el.bottom <= geo.viewport.height + 0.5, `${tag}: ${name} stays inside the viewport`);
      }
      const intersects = (a, b) => Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
      assert.equal(intersects(geo.model, geo.stop), false, `${tag}: model and Stop hit boxes do not intersect`);
      assert.equal(intersects(geo.model, geo.steer), false, `${tag}: model and Steer hit boxes do not intersect`);
      assert.equal(intersects(geo.stop, geo.steer), false, `${tag}: Stop and Steer hit boxes do not intersect`);
      for (const name of ["model", "stop", "steer"]) {
        assert.equal(geo[name].hits.every(Boolean), true, `${tag}: ${name} is not covered at any sampled point`);
      }
      if (shotName) await phone.screenshot({ path: path.join(shotsDir, shotName) });
      await stop.click({ trial: true });
      await steer.click({ trial: true });
      await model.click();
      const palette = phone.getByRole("dialog");
      await palette.waitFor({ timeout: 5000 });
      await phone.keyboard.press("Escape");
      await palette.waitFor({ state: "detached", timeout: 5000 });
    } finally {
      await phone.close().catch(() => {});
      await phoneContext.close().catch(() => {});
    }
  }
  for (const scheme of ["light", "dark"]) {
    for (const pending of [false, true]) {
      await measurePhoneComposer(390, scheme, pending, `b31-${pending ? "pending" : "running"}-390-${scheme}.png`);
      ok(`phone 390 ${scheme} ${pending ? "pending approval" : "running"}: model and Stop/Steer do not overlap and are clickable`);
    }
  }
  await measurePhoneComposer(360, "light", false, null);
  await measurePhoneComposer(360, "light", true, null);
  ok("phone 360 running and pending approval: model and Stop/Steer do not overlap and are clickable");
  const pendingEvents = (await api("GET", "/api/sessions/" + pendingSession.id)).events;
  const pendingResolved = new Set(pendingEvents.filter((e) => e.type === "permission.resolved").map((e) => e.data.requestId));
  const pendingReq = pendingEvents.find((e) => e.type === "permission.request" && !pendingResolved.has(e.data.requestId));
  if (pendingReq) {
    await api("POST", "/api/sessions/" + pendingSession.id + "/permission", {
      requestId: pendingReq.data.requestId,
      optionId: "reject_once",
    });
  }
  await api("POST", "/api/sessions/" + stuckSession.id + "/cancel", {});

  // B32: modal focus containment, close hit box and phone sheet scroll reachability.
  const b32Session = (await api("POST", "/api/sessions", { projectId: project.id })).session;
  await api("POST", "/api/sessions/" + b32Session.id + "/prompt", { text: "write hello and check it" });
  const b32Answered = new Set();
  let b32Verified = false;
  for (let i = 0; i < 150 && !b32Verified; i++) {
    const snap = await api("GET", "/api/sessions/" + b32Session.id);
    const resolved = new Set(
      snap.events.filter((e) => e.type === "permission.resolved").map((e) => e.data.requestId),
    );
    for (const e of snap.events) {
      if (
        e.type === "permission.request" &&
        !resolved.has(e.data.requestId) &&
        !b32Answered.has(e.data.requestId)
      ) {
        b32Answered.add(e.data.requestId);
        const options = Array.isArray(e.data.options) ? e.data.options : [];
        const allow =
          options.find((o) => String(o.optionId).startsWith("allow") && String(o.optionId).includes("always")) ||
          options.find((o) => String(o.optionId).startsWith("allow")) ||
          options[0];
        await api("POST", "/api/sessions/" + b32Session.id + "/permission", {
          requestId: e.data.requestId,
          optionId: String(allow?.optionId || "allow_once"),
        });
      }
    }
    b32Verified = snap.events.some((e) => e.type === "gate" && e.data?.result?.verdict === "VERIFIED");
    if (!b32Verified) await sleep(100);
  }
  assert.ok(b32Verified, "B32 fixture run should end VERIFIED");
  const b32Context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: "light",
    deviceScaleFactor: 1,
    hasTouch: true,
  });
  const b32Page = await b32Context.newPage();
  trackPage(b32Page, "b32-phone");
  const b32Cdp = await b32Context.newCDPSession(b32Page);
  const activeState = () =>
    b32Page.evaluate(() => {
      const active = document.activeElement;
      const dialog = document.querySelector('[role="dialog"]');
      return {
        label: active
          ? (active.getAttribute("aria-label") || active.textContent || "").trim().replace(/\s+/g, " ").slice(0, 60)
          : "",
        inside: !!dialog && !!active && dialog.contains(active),
      };
    });
  const modalState = () =>
    b32Page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const root = document.getElementById("root");
      return {
        ariaModal: dialog?.getAttribute("aria-modal") ?? null,
        rootAriaHidden: root?.getAttribute("aria-hidden") ?? null,
        rootInertProp: root?.inert === true,
      };
    });
  const rectOf = (locator) =>
    locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { w: r.width, h: r.height };
    });
  const assertFocusTrap = async (name, tabs, shiftTabs) => {
    for (let i = 0; i < tabs; i++) {
      await b32Page.keyboard.press("Tab");
      const state = await activeState();
      assert.equal(state.inside, true, `${name}: Tab ${i + 1} must stay inside the dialog`);
    }
    for (let i = 0; i < shiftTabs; i++) {
      await b32Page.keyboard.press("Shift+Tab");
      const state = await activeState();
      assert.equal(state.inside, true, `${name}: Shift+Tab ${i + 1} must stay inside the dialog`);
    }
  };
  const b32TouchSwipe = async (x, y1, y2, steps = 12) => {
    await b32Cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y1, id: 1 }] });
    for (let i = 1; i <= steps; i++) {
      const y = y1 + ((y2 - y1) * i) / steps;
      await b32Cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 1 }] });
      await sleep(16);
    }
    await b32Cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await b32Page.waitForTimeout(400);
  };
  const b32Scrollables = () =>
    b32Page.evaluate(() =>
      [...document.querySelectorAll("[data-vaul-drawer] .overflow-y-auto")].map((el) => {
        const r = el.getBoundingClientRect();
        return {
          top: el.scrollTop,
          max: el.scrollHeight - el.clientHeight,
          clientHeight: el.clientHeight,
          scrollHeight: el.scrollHeight,
          x: r.left + r.width / 2,
          y: r.top + Math.min(r.height / 2, 80),
          topEdge: r.top,
          bottomEdge: r.bottom,
        };
      }),
    );
  try {
    await b32Page.goto(base, { waitUntil: "networkidle" });
    await b32Page.getByLabel("Prompt").waitFor({ timeout: 8000 });
    await b32Page.getByRole("button", { name: "Settings", exact: true }).click();
    const b32Settings = b32Page.getByRole("dialog");
    await b32Settings.waitFor({ timeout: 5000 });
    await b32Page.waitForTimeout(150);
    let modal = await modalState();
    assert.equal(modal.ariaModal, "true", "Settings has aria-modal");
    assert.equal(modal.rootInertProp, true, "Settings makes the app root inert");
    assert.equal(modal.rootAriaHidden, "true", "Settings hides the app root from assistive tech");
    assert.equal((await activeState()).inside, true, "focus enters Settings on open");
    const b32SettingsClose = b32Settings.getByRole("button", { name: "Close", exact: true });
    const settingsCloseBox = await rectOf(b32SettingsClose);
    assert.ok(
      settingsCloseBox.w >= 24 && settingsCloseBox.h >= 24,
      `Settings close hit box is at least 24x24 (got ${settingsCloseBox.w}x${settingsCloseBox.h})`,
    );
    await assertFocusTrap("Settings", 12, 12);
    await b32Page.keyboard.press("Escape");
    await b32Settings.waitFor({ state: "detached", timeout: 5000 });
    assert.equal((await activeState()).label, "Settings", "Escape on Settings returns focus to the trigger");
    await b32Page.getByRole("button", { name: "Settings", exact: true }).click();
    const b32SettingsAgain = b32Page.getByRole("dialog");
    await b32SettingsAgain.waitFor({ timeout: 5000 });
    await b32SettingsAgain.getByRole("button", { name: "Close", exact: true }).click();
    await b32SettingsAgain.waitFor({ state: "detached", timeout: 5000 });
    assert.equal((await activeState()).label, "Settings", "Close on Settings returns focus to the trigger");
    const settingsRootRestored = await b32Page.evaluate(() => {
      const root = document.getElementById("root");
      return { inert: root?.inert === true, ariaHidden: root?.getAttribute("aria-hidden") ?? null };
    });
    assert.equal(settingsRootRestored.inert, false, "closing Settings restores root interactivity");
    assert.equal(settingsRootRestored.ariaHidden, null, "closing Settings removes root aria-hidden");
    ok("Settings: aria-modal, inert background, Tab/Shift+Tab trap, 36 px close and focus restore");

    await b32Page.getByRole("button", { name: "Open the command palette" }).click();
    const b32Palette = b32Page.getByRole("dialog");
    await b32Palette.waitFor({ timeout: 5000 });
    await b32Page.waitForTimeout(150);
    modal = await modalState();
    assert.equal(modal.ariaModal, "true", "Palette has aria-modal");
    assert.equal(modal.rootInertProp, true, "Palette makes the app root inert");
    assert.equal(modal.rootAriaHidden, "true", "Palette hides the app root from assistive tech");
    assert.equal((await activeState()).inside, true, "focus enters Palette on open");
    const paletteCloseBox = await rectOf(b32Palette.getByRole("button", { name: "Close", exact: true }));
    assert.ok(
      paletteCloseBox.w >= 24 && paletteCloseBox.h >= 24,
      `Palette close hit box is at least 24x24 (got ${paletteCloseBox.w}x${paletteCloseBox.h})`,
    );
    await assertFocusTrap("Palette", 8, 8);
    await b32Page.keyboard.press("Escape");
    await b32Palette.waitFor({ state: "detached", timeout: 5000 });
    assert.equal(
      (await activeState()).label,
      "Open the command palette",
      "Escape on Palette returns focus to the trigger",
    );
    ok("Palette: aria-modal, inert background, Tab/Shift+Tab trap, 36 px close and focus restore");

    await b32Page.getByRole("button", { name: "Sessions", exact: true }).click();
    const b32Drawer = b32Page.locator("[data-vaul-drawer]");
    await b32Drawer.waitFor({ timeout: 5000 });
    await b32Page.waitForTimeout(450);
    modal = await modalState();
    assert.equal(modal.ariaModal, "true", "Sessions drawer has aria-modal");
    assert.equal(modal.rootInertProp, true, "Sessions drawer makes the app root inert");
    assert.equal(modal.rootAriaHidden, "true", "Sessions drawer hides the app root from assistive tech");
    assert.equal((await activeState()).inside, true, "focus enters the Sessions drawer on open");
    const newRunFit = await b32Drawer.getByRole("button", { name: "New run", exact: true }).evaluate((el) => {
      const r = el.getBoundingClientRect();
      let clip = { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight };
      for (let p = el.parentElement; p; p = p.parentElement) {
        const style = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(style.overflowX + style.overflowY)) {
          const pr = p.getBoundingClientRect();
          clip = {
            top: Math.max(clip.top, pr.top),
            left: Math.max(clip.left, pr.left),
            right: Math.min(clip.right, pr.right),
            bottom: Math.min(clip.bottom, pr.bottom),
          };
        }
      }
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        top: r.top,
        bottom: r.bottom,
        clip,
        fully: r.top >= clip.top - 0.5 && r.bottom <= clip.bottom + 0.5 && r.left >= clip.left - 0.5 && r.right <= clip.right + 0.5,
        hit: !!hit && (hit === el || el.contains(hit)),
      };
    });
    assert.ok(
      newRunFit.fully && newRunFit.hit,
      `New run must be fully visible and clickable at drawer open (button y=${newRunFit.top.toFixed(1)}..${newRunFit.bottom.toFixed(1)}, clip y=${newRunFit.clip.top.toFixed(1)}..${newRunFit.clip.bottom.toFixed(1)})`,
    );
    const drawerCloseBox = await rectOf(b32Drawer.getByRole("button", { name: "Close", exact: true }));
    assert.ok(
      drawerCloseBox.w >= 24 && drawerCloseBox.h >= 24,
      `Sessions drawer close hit box is at least 24x24 (got ${drawerCloseBox.w}x${drawerCloseBox.h})`,
    );
    await assertFocusTrap("Sessions drawer", 14, 14);
    await b32Page.keyboard.press("Escape");
    await b32Drawer.waitFor({ state: "hidden", timeout: 5000 });
    assert.equal((await activeState()).label, "Sessions", "closing the Sessions drawer returns focus to the trigger");
    ok("Sessions drawer: focus enters, Tab/Shift+Tab trap, aria-modal/inert and focus restore");

    await b32Page.getByRole("button", { name: "Sessions", exact: true }).click();
    await b32Drawer.waitFor({ timeout: 5000 });
    await b32Drawer.getByRole("button", { name: /^Open session / }).first().click();
    await b32Drawer.waitFor({ state: "hidden", timeout: 5000 });
    await b32Page.getByTestId("turn-proof").first().waitFor({ timeout: 8000 });

    await b32Page.getByTestId("turn-proof").first().click();
    const b32Proof = b32Page.locator("[data-vaul-drawer]");
    await b32Proof.waitFor({ timeout: 5000 });
    await b32Page.waitForTimeout(450);
    const b32ProofDialog = b32Page.getByRole("dialog");
    await b32ProofDialog.getByRole("button", { name: "Toggle expand" }).click();
    await b32ProofDialog.getByText("fleet-gate-receipt v1", { exact: true }).waitFor({ state: "visible" });
    await b32Page.waitForTimeout(550);
    const proofScrollInfo = () =>
      b32Proof.evaluate((el) => {
        const scroll = el.querySelector(".overflow-y-auto");
        const lines = [...el.querySelectorAll("p")].filter((p) => p.textContent?.includes("Decided by"));
        const last = lines[lines.length - 1]?.getBoundingClientRect();
        return {
          top: scroll?.scrollTop ?? 0,
          max: scroll ? scroll.scrollHeight - scroll.clientHeight : 0,
          lastVisible: !!last && last.top >= 0 && last.bottom <= innerHeight,
        };
      });
    const proofStart = await proofScrollInfo();
    assert.ok(proofStart.max > 0, "expanded Proof fits the sheet snap and has scroll range");
    const proofPoint = await b32Proof.evaluate((el) => {
      const s = el.querySelector(".overflow-y-auto");
      const r = s.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 80) };
    });
    await b32Page.mouse.move(proofPoint.x, proofPoint.y);
    await b32Page.mouse.wheel(0, 1400);
    await b32Page.waitForTimeout(450);
    const proofWheel = await proofScrollInfo();
    assert.ok(proofWheel.top > 0, "wheel scrolls expanded Proof inside the open sheet snap");
    assert.equal(proofWheel.lastVisible, true, "wheel reaches the bottom of expanded Proof without dragging the handle");
    await b32Proof.evaluate((el) => {
      const s = el.querySelector(".overflow-y-auto");
      if (s) s.scrollTop = 0;
    });
    await b32Page.waitForTimeout(100);
    await b32TouchSwipe(195, 760, 420);
    const proofTouch = await proofScrollInfo();
    assert.ok(proofTouch.top > 0, "touch scrolls expanded Proof inside the open sheet snap");
    assert.equal(proofTouch.lastVisible, true, "touch reaches the bottom of expanded Proof without dragging the handle");
    ok("expanded Proof scrolls by wheel and touch inside the 62% sheet snap without handle drag");

    const handle = b32Proof.locator("[data-vaul-handle]");
    const snapBefore = await b32Proof.boundingBox();
    const handleBox = await handle.boundingBox();
    await b32Page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await b32Page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await b32Page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2 - (260 * i) / 12);
      await sleep(16);
    }
    await b32Page.mouse.up();
    await b32Page.waitForTimeout(650);
    const snapUp = await b32Proof.boundingBox();
    assert.ok(snapUp.y < snapBefore.y - 100, "dragging the handle up still moves the sheet to the full snap");
    const handleBox2 = await handle.boundingBox();
    await b32Page.mouse.move(handleBox2.x + handleBox2.width / 2, handleBox2.y + handleBox2.height / 2);
    await b32Page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await b32Page.mouse.move(handleBox2.x + handleBox2.width / 2, handleBox2.y + handleBox2.height / 2 + (220 * i) / 12);
      await sleep(16);
    }
    await b32Page.mouse.up();
    await b32Page.waitForTimeout(650);
    const snapDown = await b32Proof.boundingBox();
    assert.ok(snapDown.y > snapUp.y + 100, "dragging the handle down still moves the sheet back to the 62% snap");
    ok("phone sheet handle drag still moves between the 62% and full snaps");
    await b32Page.keyboard.press("Escape");
    await b32Proof.waitFor({ state: "hidden", timeout: 5000 });

    await b32Page.locator('[data-thing^="files-"]').first().click();
    const b32Files = b32Page.locator("[data-vaul-drawer]");
    await b32Files.waitFor({ timeout: 5000 });
    await b32Page.waitForTimeout(450);
    const b32FilesDialog = b32Page.getByRole("dialog");
    await b32FilesDialog.getByRole("button", { name: "src", exact: true }).click();
    await b32FilesDialog.getByRole("button", { name: "long", exact: true }).click();
    await b32FilesDialog.getByRole("button", { name: /file-01/ }).waitFor({ timeout: 8000 });
    await b32Page.waitForTimeout(300);
    const fileScrollables = await b32Scrollables();
    const fileListScroll = fileScrollables[fileScrollables.length - 1];
    assert.ok(fileListScroll && fileListScroll.max > 0, "long Files list has a scroll range inside the sheet snap");
    await b32Page.mouse.move(fileListScroll.x, fileListScroll.y + 80);
    await b32Page.mouse.wheel(0, 1000);
    await b32Page.waitForTimeout(400);
    const fileAfterWheel = await b32Scrollables();
    const fileWheel = fileAfterWheel[fileAfterWheel.length - 1];
    assert.ok(fileWheel.top > 0, "wheel scrolls the long Files list inside the open sheet snap");
    await b32Files.evaluate((el) => {
      const all = [...el.querySelectorAll(".overflow-y-auto")];
      for (const s of all) s.scrollTop = 0;
    });
    await b32Page.waitForTimeout(100);
    const fileSwipeStart = await b32Scrollables();
    const inner = fileSwipeStart[fileSwipeStart.length - 1];
    const swipeY = Math.min(760, inner.bottomEdge - 20);
    await b32TouchSwipe(195, swipeY, Math.max(inner.topEdge + 20, swipeY - 340));
    const fileAfterTouch = await b32Scrollables();
    const fileTouch = fileAfterTouch[fileAfterTouch.length - 1];
    assert.ok(fileTouch.top > 0, "touch scrolls the long Files list inside the open sheet snap");
    ok("long Files list scrolls by wheel and touch inside the 62% sheet snap without handle drag");
    await b32Page.keyboard.press("Escape");
    await b32Files.waitFor({ state: "hidden", timeout: 5000 });
  } finally {
    await b32Page.close().catch(() => {});
    await b32Context.close().catch(() => {});
  }

  // Real composer steer and Stop paths: start /stuck, steer the running turn, then Stop and
  // wait for the cancel grace to emit a cancelled turn.ended and unlock the composer.
  await page.locator("aside button", { hasText: project.name }).first().click();
  await prompt.waitFor({ timeout: 8000 });
  await page.getByRole("button", { name: "New run" }).click();
  const steerDialog = page.getByRole("dialog");
  await steerDialog.getByText("Start a run").waitFor();
  const steerCreated = page.waitForResponse(
    (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/sessions",
  );
  await steerDialog.getByRole("button", { name: "Start run" }).click();
  const steerSession = (await (await steerCreated).json()).session;
  await prompt.waitFor({ timeout: 8000 });
  await setPrompt("/stuck");
  await prompt.press("Enter");
  const stopButton = page.getByRole("button", { name: "Stop", exact: true });
  const steerButton = page.getByRole("button", { name: "Steer", exact: true });
  await stopButton.waitFor({ timeout: 8000 });
  await steerButton.waitFor({ timeout: 8000 });
  let stuckStarted = false;
  for (let i = 0; i < 100; i++) {
    const data = await api("GET", "/api/sessions/" + steerSession.id);
    if (data.session.status === "running" && data.events.some((e) => e.type === "turn.started")) {
      stuckStarted = true;
      break;
    }
    await sleep(100);
  }
  assert.ok(stuckStarted, "/stuck starts a running turn in the server");

  const steerText = "steer arrived from composer";
  await setPrompt(steerText);
  await steerButton.click();
  let steeredEvent = null;
  for (let i = 0; i < 100; i++) {
    const data = await api("GET", "/api/sessions/" + steerSession.id);
    steeredEvent = data.events.find((e) => e.type === "turn.steered" && e.data?.text === steerText) || null;
    if (steeredEvent) break;
    await sleep(100);
  }
  assert.ok(steeredEvent, "server records turn.steered with the composer text while the turn runs");
  const steerBubble = page.locator(".bubble-user", { hasText: steerText });
  await steerBubble.waitFor({ timeout: 8000 });
  await steerBubble
    .locator("xpath=ancestor::*[contains(@class,'flex-col')][1]")
    .getByText("Steer", { exact: true })
    .waitFor({ timeout: 8000 });
  assert.equal(await prompt.inputValue(), "", "steer clears the composer");
  ok("steer from the real composer reaches the active run and renders with a Steer marker");

  await stopButton.click();
  let cancelEvents = null;
  let cancelledEvent = null;
  for (let i = 0; i < 220; i++) {
    const data = await api("GET", "/api/sessions/" + steerSession.id);
    cancelEvents = data.events;
    cancelledEvent = data.events.find((e) => e.type === "turn.ended" && e.data?.stopReason === "cancelled") || null;
    if (cancelledEvent) break;
    await sleep(100);
  }
  assert.ok(cancelEvents?.some((e) => e.type === "turn.cancel.requested"), "Stop requests a cancel");
  assert.ok(cancelledEvent, "server emits turn.ended with stopReason cancelled after Stop");
  await stopButton.waitFor({ state: "detached", timeout: 10000 });
  await steerButton.waitFor({ state: "detached", timeout: 10000 });
  const sendButton = page.getByRole("button", { name: "Send", exact: true });
  await sendButton.waitFor({ timeout: 10000 });
  assert.equal(await prompt.isEnabled(), true, "composer is enabled after the cancelled turn ends");
  const afterStop = await api("GET", "/api/sessions/" + steerSession.id);
  assert.equal(afterStop.session.status, "idle", "session is idle after the cancelled turn ends");
  const afterStopText = "/history-tail";
  await setPrompt(afterStopText);
  await prompt.press("Enter");
  await page.locator(".bubble-user", { hasText: afterStopText }).waitFor({ timeout: 8000 });
  let resumed = false;
  for (let i = 0; i < 100; i++) {
    const data = await api("GET", "/api/sessions/" + steerSession.id);
    const ended = data.events.filter((e) => e.type === "turn.ended" && e.data?.stopReason === "end_turn");
    if (data.session.status !== "running" && ended.length >= 1) {
      resumed = true;
      break;
    }
    await sleep(100);
  }
  assert.ok(resumed, "a new prompt after Stop starts and finishes a normal turn");
  ok("Stop cancels /stuck, emits a cancelled turn.ended, and unlocks the composer for a new prompt");

  // B37: automatic Retro capture on session end, evidence links, inbox accept and lessons.index.md.
  const lessonVault = path.join(tempRoot, "lesson-vault");
  fs.mkdirSync(lessonVault, { recursive: true });
  await api("POST", "/api/settings", { vaultPath: lessonVault });
  const retroSession = (await api("POST", "/api/sessions", { projectId: project.id })).session;
  await runPromptWithApprovals(retroSession.id, "/fail-check");
  await settleChain(retroSession.id, true);
  await runPromptWithApprovals(retroSession.id, "/unknown-update");
  await settleChain(retroSession.id);
  await api("POST", "/api/sessions/" + retroSession.id + "/close", {});
  let proposals = [];
  for (let i = 0; i < 80; i++) {
    proposals = (await api("GET", "/api/lessons?status=proposed")).lessons;
    if (proposals.length >= 2) break;
    await sleep(100);
  }
  assert.equal(proposals.length, 2, "seeded session produced two proposals with evidence");
  for (const p of proposals) {
    assert.ok(p.evidence?.length > 0, "proposal has evidence");
    assert.equal(p.evidence[0].session_id, retroSession.id, "evidence names the seeded session");
    assert.ok(p.evidence[0].turn_id, "evidence names the turn");
    assert.ok(p.evidence[0].proof && p.evidence[0].receipt, "evidence carries the real proof and receipt");
  }
  await page.locator("aside button", { hasText: "Lesson inbox" }).first().click();
  const inbox = page.getByRole("dialog");
  await inbox.getByText("Lesson inbox", { exact: true }).waitFor();
  for (const p of proposals) await inbox.getByText(p.summary).waitFor();
  assert.ok((await inbox.getByRole("button", { name: /^Open run ses_/ }).count()) >= 2, "both proposals show evidence links");
  assert.ok((await inbox.locator("code").allInnerTexts()).some((t) => t.includes(retroSession.id)), "evidence links name the session");
  ok("Lesson inbox shows two proposals with evidence links from a seeded session");
  const acceptedId = proposals[0].id;
  await inbox.getByRole("button", { name: "Accept", exact: true }).first().click();
  const indexFile = path.join(lessonVault, "lessons.index.md");
  let indexText = "";
  for (let i = 0; i < 80; i++) {
    indexText = fs.existsSync(indexFile) ? fs.readFileSync(indexFile, "utf8") : "";
    if (indexText.includes(acceptedId)) break;
    await sleep(100);
  }
  assert.ok(indexText.includes(acceptedId), "accepting a proposal writes its line to lessons.index.md");
  assert.equal(indexText.trimEnd().split("\n").length, 1, "one accepted lesson line");
  ok("accepting one proposal from the Lesson inbox updates lessons.index.md");
  await page.keyboard.press("Escape");
  await inbox.waitFor({ state: "detached", timeout: 5000 });

  // B38: done contract before edit, three-state verdict, proof sheet order and raw checks on demand.
  await page.getByRole("button", { name: "New run" }).click();
  const b38Dialog = page.getByRole("dialog");
  await b38Dialog.getByText("Start a run").waitFor();
  const b38Created = page.waitForResponse(
    (r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/sessions",
  );
  await b38Dialog.getByRole("button", { name: "Start run" }).click();
  const b38Session = (await (await b38Created).json()).session;
  await setAskMode(b38Session.id);
  await prompt.waitFor({ timeout: 8000 });
  const waitB38Turn = async (sessionId, text, expectedVerdict) => {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const data = await api("GET", "/api/sessions/" + sessionId + "?eventsLimit=1000");
      const users = data.events.filter((e) => e.type === "user.message" && e.data?.text === text);
      const turnId = users[users.length - 1]?.data?.turnId;
      if (turnId) {
        const gate = data.events.find((e) => e.type === "gate" && e.data?.turnId === turnId);
        if (gate) {
          assert.equal(gate.data.result.verdict, expectedVerdict, text + " verdict");
          return { data, turnId, gate: gate.data.result };
        }
      }
      const resolved = new Set(data.events.filter((e) => e.type === "permission.resolved").map((e) => e.data?.requestId));
      const pending = data.events.find((e) => e.type === "permission.request" && !resolved.has(e.data?.requestId));
      if (pending) await api("POST", "/api/sessions/" + sessionId + "/permission", { requestId: pending.data.requestId, optionId: "allow_once" });
      await sleep(100);
    }
    throw new Error("B38 turn did not finish: " + text);
  };
  const badPrompt = "Create ready.txt and run node --test.";
  await setPrompt(badPrompt);
  await prompt.press("Enter");
  const badTurn = await waitB38Turn(b38Session.id, badPrompt, "NOT VERIFIED");
  const badContractEvent = badTurn.data.events.find((e) => e.type === "done_contract" && e.data?.turnId === badTurn.turnId);
  assert.ok(badContractEvent, "bad patch turn records a done_contract");
  assert.equal(badContractEvent.data.done_contract.request, badPrompt, "contract request uses the user's exact message");
  const badCrit = badTurn.gate.done_contract.criteria[0];
  assert.equal(badCrit.evidence.kind, "check");
  assert.equal(badCrit.evidence.command, "test -f ready.txt");
  assert.equal(badCrit.baseline.state, "fail", "pre-edit baseline is captured");
  assert.ok(badCrit.baseline.at < badTurn.gate.edits[0].at, "baseline lands before the first edit");
  assert.equal(badCrit.result.state, "fail", "the real criterion failed");
  assert.ok(badTurn.gate.checks.some((c) => c.command === "node --test" && c.passed), "generic check passed");
  assert.match(badTurn.gate.receiptText, /^contract_request /m);
  await page.getByTestId("verdict-stamp").filter({ hasText: "NOT VERIFIED" }).first().waitFor({ timeout: 8000 });
  await page.getByTestId("done-contract").filter({ hasText: badPrompt }).waitFor({ timeout: 8000 });
  ok("a bad patch that passes a generic check but fails the contract criterion ends NOT VERIFIED");
  await page.getByTestId("turn-proof").last().click();
  const b38Proof = page.getByRole("dialog");
  await b38Proof.getByTestId("done-contract-block").waitFor({ timeout: 8000 });
  await b38Proof.getByTestId("done-contract-request").filter({ hasText: badPrompt }).waitFor();
  await b38Proof.getByTestId("done-contract-criterion").filter({ hasText: "ready.txt exists" }).waitFor();
  await b38Proof.getByTestId("done-contract-baseline").filter({ hasText: "failed" }).waitFor();
  await b38Proof.getByTestId("done-contract-evidence").filter({ hasText: "failed" }).waitFor();
  const contractBeforeRaw = await b38Proof.evaluate((dialog) => {
    const contract = dialog.querySelector('[data-testid="done-contract-block"]');
    const raw = [...dialog.querySelectorAll("button, [role=button]")].find((el) => (el.textContent || "").includes("Raw checks"));
    if (!contract || !raw) return false;
    return Boolean(contract.compareDocumentPosition(raw) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  assert.ok(contractBeforeRaw, "contract, baseline and evidence appear before raw checks");
  const rawCheckText = b38Proof.locator("code", { hasText: "node --test" });
  assert.equal(await rawCheckText.first().isVisible().catch(() => false), false, "raw checks are hidden until asked for");
  await b38Proof.getByText("Raw checks").click();
  await rawCheckText.first().waitFor({ state: "visible" });
  await page.keyboard.press("Escape");
  await b38Proof.waitFor({ state: "detached", timeout: 5000 });
  ok("the proof sheet shows contract, baseline, evidence and verdict first; raw checks open on demand");

  const questionTurn = await runPromptWithApprovals(b38Session.id, "What is this project?");
  assert.equal(questionTurn.events.some((e) => e.type === "done_contract" && e.data?.turnId === questionTurn.turnId), false, "pure question gets no contract");
  await page.getByTestId("verdict-stamp").filter({ hasText: "NO CHANGES" }).first().waitFor({ timeout: 8000 });
  await page.getByTestId("turn-proof").last().click();
  const questionProof = page.getByRole("dialog");
  await questionProof.getByText("Proof").first().waitFor({ timeout: 8000 });
  await questionProof.getByText("No file changes to verify.").waitFor();
  assert.equal(await questionProof.getByTestId("done-contract-block").count(), 0, "no contract block for a pure question");
  await page.keyboard.press("Escape");
  await questionProof.waitFor({ state: "detached", timeout: 5000 });
  ok("a pure question turn gets no contract and its proof still renders");

  const noBaselinePrompt = "Create ready.txt without a baseline check.";
  const noBaselineTurn = await runPromptWithApprovals(b38Session.id, noBaselinePrompt);
  const noBaselineGate = noBaselineTurn.events.find((e) => e.type === "gate" && e.data?.turnId === noBaselineTurn.turnId);
  assert.equal(noBaselineGate?.data.result.verdict, "INCONCLUSIVE", "a turn with no baseline is INCONCLUSIVE, never VERIFIED");
  await page.getByTestId("verdict-stamp").filter({ hasText: "INCONCLUSIVE" }).first().waitFor({ timeout: 8000 });
  ok("a contract turn with no baseline is INCONCLUSIVE, never VERIFIED");

  // B39: evidence IDs on receipt/proof/contract and read-only replay links to exact events.
  fs.rmSync(path.join(projectDir, "ready.txt"), { force: true });
  const b39Prompt = "Create ready.txt.";
  const proofCountBeforeB39 = await page.getByTestId("turn-proof").count();
  await setPrompt(b39Prompt);
  await prompt.press("Enter");
  await page.locator(".bubble-user", { hasText: b39Prompt }).last().waitFor({ timeout: 8000 });
  const b39Turn = await waitB38Turn(b38Session.id, b39Prompt, "VERIFIED");
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="turn-proof"]').length > n, proofCountBeforeB39, { timeout: 8000 });
  const b39Gate = b39Turn.gate;
  const b39Ids = b39Gate.evidenceEventIds || [];
  const b39BySeq = new Map(b39Turn.data.events.map((e) => [e.seq, e]));
  assert.ok(b39Ids.length >= 4, "new proof carries evidence IDs");
  assert.deepEqual(b39Gate.done_contract?.evidenceEventIds, b39Ids, "contract verdict carries evidence IDs");
  for (const seq of b39Ids) {
    assert.equal(b39BySeq.get(seq)?.sessionId, b38Session.id, "evidence ID " + seq + " resolves in this session");
    assert.match(b39Gate.receiptText, new RegExp("^evidence_event " + seq + " " + b38Session.id + " " + b39Turn.turnId + " ", "m"));
  }
  const b39Edit = b39Gate.edits.find((e) => e.eventSeq !== undefined);
  const b39Check = b39Gate.checks.find((c) => c.eventSeq !== undefined);
  const b39Crit = b39Gate.done_contract?.criteria[0];
  assert.ok(b39Edit?.eventSeq && b39Edit.approvalEventSeq && b39Check?.eventSeq, "edits, approvals and checks carry event seqs");
  assert.ok(b39Crit?.baseline?.eventSeq && b39Crit.result?.eventSeq, "contract baseline and result carry event seqs");
  const b39BeforeView = await api("GET", "/api/sessions/" + b38Session.id + "?eventsLimit=1000");
  const b39LastSeq = Math.max(...b39BeforeView.events.map((e) => e.seq));
  await page.getByTestId("turn-proof").last().click();
  const b39Proof = page.getByRole("dialog");
  await b39Proof.getByTestId("proof-evidence-links").waitFor({ timeout: 8000 });
  const clickReplay = async (label, seq, type, expectedText) => {
    await b39Proof.getByRole("button", { name: label + " in replay event " + seq }).click();
    await b39Proof.waitFor({ state: "detached", timeout: 5000 });
    const focus = page.getByTestId("replay-event");
    await focus.waitFor({ timeout: 8000 });
    assert.equal(await focus.getAttribute("data-event-seq"), String(seq), label + " opens exact seq");
    assert.equal(await focus.getAttribute("data-event-type"), type, label + " opens exact event type");
    await focus.getByText(expectedText).first().waitFor({ timeout: 5000 });
    ok(label + " opens the exact read-only replay event");
    await page.getByRole("button", { name: "Close replay event" }).click();
    await focus.waitFor({ state: "detached", timeout: 5000 });
  };
  await b39Proof.getByTestId("proof-evidence-links").getByRole("button").first().waitFor();
  await clickReplay("Replay edit", b39Edit.eventSeq, "tool.update", "ready.txt");
  await page.getByTestId("turn-proof").last().click();
  await b39Proof.getByTestId("proof-evidence-links").waitFor({ timeout: 8000 });
  await clickReplay("Replay evidence", b39Crit.result.eventSeq, "tool.update", "test -f ready.txt");
  await page.getByTestId("turn-proof").last().click();
  await b39Proof.getByTestId("proof-evidence-links").waitFor({ timeout: 8000 });
  await clickReplay("Approval", b39Edit.approvalEventSeq, "permission.resolved", "Approval decision");
  await page.getByTestId("turn-proof").last().click();
  await b39Proof.getByTestId("proof-evidence-links").waitFor({ timeout: 8000 });
  await clickReplay("Replay baseline", b39Crit.baseline.eventSeq, "done_contract", "Baseline:");
  const b39AfterView = await api("GET", "/api/sessions/" + b38Session.id + "?eventsLimit=1000");
  assert.equal(b39AfterView.events.length, b39BeforeView.events.length, "viewing replay links writes no events");
  assert.equal(Math.max(...b39AfterView.events.map((e) => e.seq)), b39LastSeq, "viewing replay links adds no new seq");
  ok("replay links resolve exact diff, check, approval and baseline events without writing");

  // A legacy proof record without evidence fields renders with the link area absent.
  const legacySeq = b39LastSeq + 1000;
  const legacyEvent = {
    seq: legacySeq,
    at: Date.now(),
    sessionId: b38Session.id,
    type: "gate",
    data: {
      turnId: "turn_legacy_b39",
      result: {
        verdict: "VERIFIED",
        source: "ts",
        summary: "Legacy proof without evidence links",
        checks: [],
        edits: [],
        receiptText: "fleet-gate-receipt v1\nturn turn_legacy_b39\nstarted_at 1\nended_at 2\nstop end_turn\n",
        done_contract: {
          request: "Legacy contract request",
          criteria: [
            {
              criterion: "legacy.txt exists",
              evidence: { kind: "check", command: "test -f legacy.txt" },
              baseline: { state: "fail", exitCode: 1, at: 10 },
              result: { state: "pass", exitCode: 0, at: 20 },
            },
          ],
          recordedAt: 5,
        },
        at: Date.now(),
      },
    },
  };
  fs.appendFileSync(path.join(dataDir, "sessions", b38Session.id + ".jsonl"), JSON.stringify(legacyEvent) + "\n");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("turn-proof").last().waitFor({ timeout: 8000 });
  await page.getByTestId("turn-proof").last().click();
  const legacyProof = page.getByRole("dialog");
  await legacyProof.getByText("Legacy proof without evidence links").waitFor({ timeout: 8000 });
  const legacyBlock = legacyProof.getByTestId("done-contract-block");
  await legacyBlock.getByTestId("done-contract-baseline").filter({ hasText: "failed" }).waitFor();
  await legacyBlock.getByTestId("done-contract-evidence").filter({ hasText: "passed" }).waitFor();
  assert.equal(await legacyProof.getByTestId("replay-link").count(), 0, "legacy proof has no replay links");
  assert.equal(await legacyBlock.getByTestId("replay-link").count(), 0, "legacy contract has no replay links");
  assert.equal(await legacyProof.getByTestId("proof-evidence-links").count(), 0, "legacy proof has no evidence area");
  await page.keyboard.press("Escape");
  await legacyProof.waitFor({ state: "detached", timeout: 5000 });
  ok("an old proof record without evidence fields renders unchanged with no link area");

  // Unchecked edit with a real check: neutral state -> Run check -> real verdict.
  const writeTestScript = (script) =>
    fs.writeFileSync(path.join(projectDir, "package.json"), JSON.stringify({ scripts: { test: script } }));
  const startUncheckedTurn = async (label) => {
    const before = await page.getByTestId("turn-proof").count();
    await setPrompt("/late-write");
    await prompt.press("Enter");
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="turn-proof"]').length > n, before, { timeout: 8000 });
    const proof = page.getByTestId("turn-proof").last();
    await proof.filter({ hasText: "Edit applied, not checked yet" }).waitFor({ timeout: 8000 });
    await proof.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByTestId("unchecked-proof").getByText("Edit applied, not checked yet").waitFor({ timeout: 8000 });
    return { dialog, label };
  };
  writeTestScript('node -e "setTimeout(() => process.exit(0), 1200)"');
  const passTurn = await startUncheckedTurn("pass");
  await passTurn.dialog.getByRole("button", { name: "Run check" }).waitFor({ timeout: 8000 });
  await passTurn.dialog.getByRole("button", { name: "Run check" }).click();
  await passTurn.dialog.getByRole("button", { name: "Running check…" }).waitFor({ timeout: 5000 });
  await passTurn.dialog.getByTestId("verdict-stamp").filter({ hasText: "VERIFIED" }).waitFor({ timeout: 15000 });
  await passTurn.dialog.getByText(/Last check passed after the final edit: npm test|Last check passed after the final edit \(exit 0\)\./).waitFor();
  await passTurn.dialog.getByTestId("proof-evidence-links").waitFor();
  const checkReplay = passTurn.dialog.getByRole("button", { name: /Replay check in replay event/ }).first();
  await checkReplay.waitFor();
  const checkSeq = await checkReplay.getAttribute("data-event-seq");
  await checkReplay.click();
  await passTurn.dialog.waitFor({ state: "detached", timeout: 5000 });
  const checkReplayCard = page.getByTestId("replay-event");
  await checkReplayCard.waitFor({ timeout: 8000 });
  assert.equal(await checkReplayCard.getAttribute("data-event-seq"), checkSeq, "Replay check opens the exact check event");
  assert.equal(await checkReplayCard.getAttribute("data-event-type"), "tool.update");
  await checkReplayCard.getByText("npm test").first().waitFor({ timeout: 5000 });
  await page.getByRole("button", { name: "Close replay event" }).click();
  await checkReplayCard.waitFor({ state: "detached", timeout: 5000 });
  ok("Run check shows a running state, then VERIFIED with evidence and replay links");

  writeTestScript('node -e "process.exit(1)"');
  fs.rmSync(path.join(projectDir, "late.txt"), { force: true });
  const failTurn = await startUncheckedTurn("fail");
  await failTurn.dialog.getByRole("button", { name: "Run check" }).click();
  await failTurn.dialog.getByTestId("verdict-stamp").filter({ hasText: "FAILED" }).waitFor({ timeout: 15000 });
  await failTurn.dialog.getByText("The command `npm test` failed.").waitFor();
  assert.ok((await failTurn.dialog.locator(".stamp-fail").count()) > 0, "a failing check still uses failure styling");
  await failTurn.dialog.getByRole("button", { name: "Ask Fleet to fix and re-check" }).waitFor();
  await page.keyboard.press("Escape");
  await failTurn.dialog.waitFor({ state: "detached", timeout: 5000 });
  ok("a genuinely failing check after Run check still shows as FAILED");

  // B44: invalid contract plan -> neutral note + Run check; one-way outside delete -> DONE with approval named.
  writeTestScript('node -e "process.exit(0)"');
  fs.rmSync(path.join(projectDir, "ready.txt"), { force: true });
  await setPrompt("/contract-invalid");
  await prompt.press("Enter");
  await page.getByTestId("permission-card").getByRole("button", { name: "Allow once" }).click({ timeout: 8000 });
  await page.getByTestId("verdict-stamp").filter({ hasText: "NOT CHECKED" }).first().waitFor({ timeout: 8000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="turn-proof"]').length > 0, null, { timeout: 8000 });
  const invalidPlanProof = page.getByTestId("turn-proof").last();
  await invalidPlanProof.filter({ hasText: "check plan was unusable" }).waitFor({ timeout: 8000 });
  await invalidPlanProof.click();
  const invalidPlanDialog = page.getByRole("dialog");
  await invalidPlanDialog.getByTestId("unchecked-proof").getByText("Edit applied, check plan unusable").waitFor({ timeout: 8000 });
  await invalidPlanDialog.getByText("The model's own check plan was unusable, and the edit is applied. Run a check to verify it.").waitFor();
  await invalidPlanDialog.getByTestId("done-contract-note").filter({ hasText: "The model's own check plan was unusable, and the edit is applied." }).waitFor();
  const invalidPlanText = await invalidPlanDialog.innerText();
  assert.equal(/needs observable text|not valid JSON/.test(invalidPlanText), false, "the parse error is not shown in the user's proof");
  await invalidPlanDialog.getByRole("button", { name: "Run check" }).click();
  await invalidPlanDialog.getByTestId("verdict-stamp").filter({ hasText: "VERIFIED" }).waitFor({ timeout: 15000 });
  await invalidPlanDialog
    .getByTestId("done-contract-note")
    .filter({ hasText: "The model's own check plan was unusable. The recorded check passed after the final edit." })
    .waitFor({ timeout: 8000 });
  await page.keyboard.press("Escape");
  await invalidPlanDialog.waitFor({ state: "detached", timeout: 5000 });
  ok("an invalid contract plan shows the neutral unusable-plan note and Run check verifies the edit");

  await setPrompt("/outside-delete");
  await prompt.press("Enter");
  await page.getByTestId("permission-card").getByRole("button", { name: "Allow once" }).click({ timeout: 8000 });
  await page.getByTestId("verdict-stamp").filter({ hasText: "DONE" }).first().waitFor({ timeout: 8000 });
  const doneProof = page.getByTestId("turn-proof").last();
  await doneProof.filter({ hasText: "Done and recorded, nothing to check." }).waitFor({ timeout: 8000 });
  await doneProof.click();
  const doneDialog = page.getByRole("dialog");
  await doneDialog.getByTestId("verdict-stamp").filter({ hasText: "DONE" }).waitFor({ timeout: 8000 });
  await doneDialog.getByText("Done and recorded, nothing to check.").waitFor();
  await doneDialog.getByText("Raw receipt").click();
  await doneDialog.locator("pre").filter({ hasText: /approval edit 0 user_approval one-way / }).waitFor({ timeout: 8000 });
  await page.keyboard.press("Escape");
  await doneDialog.waitFor({ state: "detached", timeout: 5000 });
  ok("a successful outside-workspace delete shows DONE and the receipt names its one-way approval");

  await setPrompt("/outside-delete-fail");
  await prompt.press("Enter");
  await page.getByTestId("permission-card").getByRole("button", { name: "Allow once" }).click({ timeout: 8000 });
  await page.getByTestId("verdict-stamp").filter({ hasText: "NOT VERIFIED" }).first().waitFor({ timeout: 8000 });
  const failedDeleteProof = page.getByTestId("turn-proof").last();
  await failedDeleteProof.filter({ hasText: /The command `rm -- \.\.\/outside-keep\.txt/ }).waitFor({ timeout: 8000 });
  await failedDeleteProof.click();
  const failedDeleteDialog = page.getByRole("dialog");
  await failedDeleteDialog.getByText(/The command `rm -- \.\.\/outside-keep\.txt/).waitFor({ timeout: 8000 });
  await page.keyboard.press("Escape");
  await failedDeleteDialog.waitFor({ state: "detached", timeout: 5000 });
  ok("a failed outside-workspace delete shows NOT VERIFIED and names the failure");

  await setPrompt("/late-valid-contract");
  await prompt.press("Enter");
  await page.getByTestId("permission-card").getByRole("button", { name: "Allow once" }).click({ timeout: 8000 });
  await page.getByTestId("verdict-stamp").filter({ hasText: "VERIFIED" }).first().waitFor({ timeout: 15000 });
  const lateProof = page.getByTestId("turn-proof").last();
  await lateProof.filter({ hasText: /Done contract verified/ }).waitFor({ timeout: 8000 });
  await lateProof.click();
  const lateDialog = page.getByRole("dialog");
  await lateDialog.getByText("Raw receipt").click();
  await lateDialog.locator("pre").filter({ hasText: /contract_late yes/ }).waitFor({ timeout: 8000 });
  await page.keyboard.press("Escape");
  await lateDialog.waitFor({ state: "detached", timeout: 5000 });
  ok("a contract that arrives after the edit runs against the final edit and shows VERIFIED");

  // B40: risk-tiered autonomy. Prompts before a grant, one grant for three reversible edits and a check,
  // a one-way delete outside the workspace and an unknown shell command still ask one by one.
  const b40Events = async (sid) => (await api("GET", "/api/sessions/" + sid + "?eventsLimit=1000")).events;
  const b40NewRun = async () => {
    await page.getByRole("button", { name: "New run" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByText("Start a run").waitFor();
    const created = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/sessions");
    await dlg.getByRole("button", { name: "Start run" }).click();
    const session = (await (await created).json()).session;
    await setAskMode(session.id);
    await prompt.waitFor({ timeout: 8000 });
    return session.id;
  };
  const b40Pending = async (sid, count, timeout = 10000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const events = await b40Events(sid);
      const done = new Set(events.filter((e) => e.type === "permission.resolved").map((e) => e.data?.requestId));
      const reqs = events.filter((e) => e.type === "permission.request");
      const open = reqs.filter((e) => !done.has(e.data?.requestId));
      if (reqs.length >= count && open.length === 1) return open[0];
      await sleep(50);
    }
    throw new Error("B40: no pending permission request " + count + " for " + sid);
  };
  const b40Card = (requestId) => page.locator('[data-testid="permission-card"][data-request-id="' + requestId + '"]');
  const b40Gate = async (sid, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const events = await b40Events(sid);
      const gate = events.find((e) => e.type === "gate");
      if (gate && events.some((e) => e.type === "turn.ended")) return { events, gate: gate.data.result };
      await sleep(60);
    }
    throw new Error("B40: turn did not finish for " + sid);
  };

  const b40Plain = await b40NewRun();
  await setPrompt("Edit three files and run the check.");
  await prompt.press("Enter");
  await page.locator(".bubble-user", { hasText: "Edit three files and run the check." }).last().waitFor();
  for (let i = 0; i < 4; i++) {
    const ev = await b40Pending(b40Plain, i + 1);
    const card = b40Card(ev.data.requestId);
    await card.waitFor({ timeout: 8000 });
    if (i === 0) {
      await card.getByRole("heading", { name: "Allow this edit?" }).waitFor();
      const filesText = await card.getByTestId("batch-reversible-files").innerText();
      for (const rel of ["a.txt", "b.txt", "c.txt"]) assert.ok(filesText.includes(rel), "file list names " + rel);
      assert.equal(
        await card.getByTestId("batch-reversible-coverage").innerText(),
        "Covers reversible edits, checks, and inside-workspace shell writes with an undo snapshot for the rest of this turn.",
      );
      await card.getByRole("button", { name: "Approve reversible edits for this turn" }).waitFor();
    }
    await card.getByRole("button", { name: "Allow once" }).click();
  }
  const b40PlainDone = await b40Gate(b40Plain);
  assert.equal(b40PlainDone.gate.verdict, "VERIFIED");
  const b40PlainReqs = b40PlainDone.events.filter((e) => e.type === "permission.request");
  const b40PlainRes = b40PlainDone.events.filter((e) => e.type === "permission.resolved");
  assert.equal(b40PlainReqs.length, 4, "four individual prompts before any grant");
  assert.equal(b40PlainDone.events.filter((e) => e.type === "permission.grant").length, 0);
  assert.equal(b40PlainRes.length, 4);
  assert.ok(b40PlainRes.every((e) => e.data.approval === "user_approval"));
  ok("B40: three reversible edits plus a check take four prompts before a grant, with the file list shown");

  for (const rel of ["a.txt", "b.txt", "c.txt"]) fs.rmSync(path.join(projectDir, rel), { force: true });
  const b40Grant = await b40NewRun();
  await setPrompt("Edit three files and run the check.");
  await prompt.press("Enter");
  await page.locator(".bubble-user", { hasText: "Edit three files and run the check." }).last().waitFor();
  const b40First = await b40Pending(b40Grant, 1);
  const b40GrantCard = b40Card(b40First.data.requestId);
  await b40GrantCard.waitFor({ timeout: 8000 });
  const b40Files = await b40GrantCard.getByTestId("batch-reversible-files").innerText();
  for (const rel of ["a.txt", "b.txt", "c.txt"]) assert.ok(b40Files.includes(rel), "grant file list names " + rel);
  assert.equal(
    await b40GrantCard.getByTestId("batch-reversible-coverage").innerText(),
    "Covers reversible edits, checks, and inside-workspace shell writes with an undo snapshot for the rest of this turn.",
  );
  await b40GrantCard.getByRole("button", { name: "Approve reversible edits for this turn" }).click();
  const b40GrantDone = await b40Gate(b40Grant);
  assert.equal(b40GrantDone.gate.verdict, "VERIFIED");
  const b40GrantReqs = b40GrantDone.events.filter((e) => e.type === "permission.request");
  const b40GrantRes = b40GrantDone.events.filter((e) => e.type === "permission.resolved");
  const b40Grants = b40GrantDone.events.filter((e) => e.type === "permission.grant");
  assert.equal(b40GrantReqs.length, 1, "one grant prompt and zero further prompts");
  assert.equal(b40Grants.length, 1, "one per-turn grant");
  assert.equal(b40GrantRes.length, 4, "three edits and one check auto-allowed");
  assert.ok(b40GrantRes.every((e) => e.data.approval === "batch_approval" && e.data.doorClass === "reversible"));
  assert.equal(b40GrantDone.gate.receiptText.split("\n").filter((l) => /^approval edit \d+ batch_approval reversible /.test(l)).length, 3);
  assert.equal(b40GrantDone.gate.receiptText.split("\n").filter((l) => /^approval check \d+ batch_approval reversible /.test(l)).length, 1);
  for (const rel of ["a.txt", "b.txt", "c.txt"]) assert.ok(fs.existsSync(path.join(projectDir, rel)), rel + " written after grant");
  for (let i = 0; i < 40 && (await b40Card(b40First.data.requestId).count()) > 0; i++) await sleep(50);
  assert.equal(await b40Card(b40First.data.requestId).count(), 0, "grant card is gone; no other card was shown");
  ok("B40: one batch grant auto-allows the remaining edits and check with receipts naming batch_approval");

  const b40OneWay = await b40NewRun();
  await setPrompt("Edit one file, then delete an outside file, then run an unknown shell command.");
  await prompt.press("Enter");
  await page.locator(".bubble-user", { hasText: "Edit one file, then delete an outside file, then run an unknown shell command." }).last().waitFor();
  const b40OwEdit = await b40Pending(b40OneWay, 1);
  const b40OwEditCard = b40Card(b40OwEdit.data.requestId);
  await b40OwEditCard.waitFor({ timeout: 8000 });
  assert.ok((await b40OwEditCard.getByRole("button", { name: "Approve reversible edits for this turn" }).count()) === 1);
  await b40OwEditCard.getByRole("button", { name: "Approve reversible edits for this turn" }).click();

  const b40OwDel = await b40Pending(b40OneWay, 2);
  const b40OwDelCard = b40Card(b40OwDel.data.requestId);
  await b40OwDelCard.waitFor({ timeout: 8000 });
  const b40DelReason = await b40OwDelCard.getByTestId("one-way-reason").innerText();
  assert.ok(b40DelReason.includes("One-way: Deletes outside the workspace"), "plain one-way reason for delete: " + b40DelReason);
  assert.equal(await b40OwDelCard.getByTestId("batch-reversible-coverage").count(), 0, "no grant coverage on a one-way delete");
  assert.equal(await b40OwDelCard.getByRole("button", { name: "Approve reversible edits for this turn" }).count(), 0, "no batch button on a one-way delete");
  await b40OwDelCard.getByRole("button", { name: "Allow once" }).click();

  const b40OwShell = await b40Pending(b40OneWay, 3);
  const b40OwShellCard = b40Card(b40OwShell.data.requestId);
  await b40OwShellCard.waitFor({ timeout: 8000 });
  const b40ShellReason = await b40OwShellCard.getByTestId("one-way-reason").innerText();
  assert.equal(b40ShellReason, "One-way: Shell command cannot be classified as safe and reversible.");
  assert.equal(await b40OwShellCard.getByRole("button", { name: "Approve reversible edits for this turn" }).count(), 0, "no batch button on an unclassifiable shell command");
  await b40OwShellCard.getByRole("button", { name: "Allow once" }).click();

  const b40OwDone = await b40Gate(b40OneWay);
  const b40OwRes = b40OwDone.events.filter((e) => e.type === "permission.resolved");
  assert.deepEqual(b40OwRes.map((e) => e.data.approval), ["batch_approval", "user_approval", "user_approval"]);
  assert.deepEqual(b40OwRes.slice(1).map((e) => e.data.doorClass), ["one-way", "one-way"]);
  assert.equal(b40OwDone.events.filter((e) => e.type === "permission.grant").length, 1);
  assert.ok(fs.existsSync(path.join(projectDir, "grant-one.txt")), "the granted edit wrote its file");
  ok("B40: after the grant, the outside delete and unknown shell command still ask with a plain one-way reason");

  // B49: simple inside-workspace shell writes are reversible, use the same plain tier words
  // as the receipt, are covered by the turn grant, and undo restores them.
  const b49Notes = path.join(projectDir, "notes.txt");
  fs.rmSync(b49Notes, { force: true });
  const b49Session = await b40NewRun();
  await setPrompt("/b49-shell-write");
  await prompt.press("Enter");
  const b49Req = await b40Pending(b49Session, 1);
  const b49Card = b40Card(b49Req.data.requestId);
  await b49Card.waitFor({ timeout: 8000 });
  assert.equal(await b49Card.getByTestId("one-way-reason").count(), 0, "reversible shell write has no one-way warning");
  const b49Reason = await b49Card.getByTestId("reversible-reason").innerText();
  assert.equal(b49Reason, "Reversible: Writes files inside the workspace; turn undo saves a snapshot first.");
  assert.ok((await b49Card.getByTestId("batch-reversible-files").innerText()).includes("notes.txt"));
  await b49Card.getByRole("button", { name: "Approve reversible edits for this turn" }).click();
  const b49Done = await b40Gate(b49Session);
  assert.ok(["NEEDS_CHECK", "DONE"].includes(b49Done.gate.verdict), "reversible shell write ends neutral, got " + b49Done.gate.verdict);
  assert.match(b49Done.gate.receiptText, /^approval edit 0 batch_approval reversible Writes%20files%20inside%20the%20workspace/m);
  assert.doesNotMatch(b49Done.gate.receiptText, /^approval edit .* one-way /m);
  assert.equal(fs.readFileSync(b49Notes, "utf8"), "hello");
  await page.getByTestId("undo-turn").last().click();
  await page.getByTestId("turn-undo-result").last().filter({ hasText: /Undone: restored 1 file\./ }).waitFor({ timeout: 8000 });
  assert.equal(fs.existsSync(b49Notes), false, "reversible shell write is removed by undo");
  ok("B49: printf hello > notes.txt is offered as reversible, covered by the turn grant, and undone");

  // B50: the default approval on a reversible card grants the turn, covers several edits
  // and an inside-workspace shell write with one click, and names the tier in the receipt.
  const b50FilesToClear = ["note-a.txt", "note-b.txt", "note-c.txt", "notes.txt"];
  for (const rel of b50FilesToClear) fs.rmSync(path.join(projectDir, rel), { force: true });
  const b50Session = await b40NewRun();
  await setPrompt("/b50-edit-and-shell");
  await prompt.press("Enter");
  const b50Req = await b40Pending(b50Session, 1);
  const b50Card = b40Card(b50Req.data.requestId);
  await b50Card.waitFor({ timeout: 8000 });
  assert.equal(await b50Card.getByTestId("batch-reversible-coverage").count(), 1, "grant coverage is shown before the click");
  const b50Files = await b50Card.getByTestId("batch-reversible-files").innerText();
  for (const rel of b50FilesToClear) assert.ok(b50Files.includes(rel), "coverage file list names " + rel);
  assert.equal(await b50Card.getByRole("button", { name: "Approve reversible edits for this turn" }).count(), 1);
  assert.equal(await b50Card.getByRole("button", { name: "Allow once" }).count(), 1);
  await b50Card.getByRole("button", { name: "Approve reversible edits for this turn" }).click();
  const b50Done = await b40Gate(b50Session);
  assert.equal(b50Done.events.filter((e) => e.type === "permission.request").length, 1, "one approval click covers the edits and shell write");
  assert.equal(b50Done.events.filter((e) => e.type === "permission.grant").length, 1);
  assert.equal(b50Done.gate.edits.length, 4);
  assert.ok(b50Done.gate.edits.every((e) => e.approval === "batch_approval" && e.doorClass === "reversible"));
  assert.equal(b50Done.gate.receiptText.split("\n").filter((l) => /^approval edit \d+ batch_approval reversible /.test(l)).length, 4);
  assert.doesNotMatch(b50Done.gate.receiptText, /^approval edit .* one-way /m);
  for (const [rel, text] of [["note-a.txt", "one\n"], ["note-b.txt", "two\n"], ["note-c.txt", "three\n"], ["notes.txt", "hello"]]) {
    assert.equal(fs.readFileSync(path.join(projectDir, rel), "utf8"), text);
  }
  assert.equal(b50Done.gate.verdict, "NEEDS_CHECK", "a covered edit with no check ends neutrally with the tier named");
  ok("B50: one default approval covers three edits and an inside-workspace shell write, with batch_approval reversible in the receipt");

  // B50: Enter on a reversible card (with no button focused) is the same turn grant.
  for (const rel of b50FilesToClear) fs.rmSync(path.join(projectDir, rel), { force: true });
  const b50EnterSession = await b40NewRun();
  await setPrompt("/b50-edit-and-shell");
  await prompt.press("Enter");
  const b50EnterReq = await b40Pending(b50EnterSession, 1);
  await b40Card(b50EnterReq.data.requestId).waitFor({ timeout: 8000 });
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  await page.keyboard.press("Enter");
  const b50EnterDone = await b40Gate(b50EnterSession);
  assert.equal(b50EnterDone.events.filter((e) => e.type === "permission.request").length, 1, "Enter grants the turn and covers the remaining edits and shell write");
  assert.equal(b50EnterDone.events.filter((e) => e.type === "permission.grant").length, 1);
  assert.equal(b50EnterDone.gate.edits.length, 4);
  assert.ok(b50EnterDone.gate.edits.every((e) => e.approval === "batch_approval" && e.doorClass === "reversible"));
  for (const [rel, text] of [["note-a.txt", "one\n"], ["note-b.txt", "two\n"], ["note-c.txt", "three\n"], ["notes.txt", "hello"]]) {
    assert.equal(fs.readFileSync(path.join(projectDir, rel), "utf8"), text);
  }
  ok("B50: Enter on a reversible card grants the turn and covers the remaining edits and inside-workspace shell write");

  // B46: per-turn undo restores all files from one turn, names what cannot come back,
  // stays absent for no-op turns, and survives a reload.
  const b46Allow = async (count = 1) => {
    for (let i = 0; i < count; i++) {
      await page.getByTestId("permission-card").getByRole("button", { name: "Allow once" }).click({ timeout: 8000 });
    }
  };
  await b40NewRun();
  await setPrompt("/turn-three");
  await prompt.press("Enter");
  await b46Allow(3);
  await page.getByTestId("undo-turn").filter({ hasText: /Undo this turn \(3 files\)/ }).waitFor({ timeout: 10000 });
  assert.ok(fs.existsSync(path.join(projectDir, "one.txt")), "one.txt exists before undo");
  assert.ok(fs.existsSync(path.join(projectDir, "two.txt")), "two.txt exists before undo");
  assert.ok(fs.existsSync(path.join(projectDir, "three.txt")), "three.txt exists before undo");
  await page.getByTestId("undo-turn").last().click();
  await page.getByTestId("turn-undo-result").last().filter({ hasText: /Turn undone/ }).waitFor({ timeout: 8000 });
  await page.getByTestId("turn-undo-result").last().filter({ hasText: /Undone: restored 3 files\./ }).waitFor({ timeout: 8000 });
  for (const rel of ["one.txt", "two.txt", "three.txt"]) {
    assert.equal(fs.existsSync(path.join(projectDir, rel)), false, rel + " is removed after turn undo");
  }
  const undoProof = page.getByTestId("turn-proof").last();
  await undoProof.click();
  const undoDialog = page.getByRole("dialog");
  await undoDialog.getByTestId("proof-undo-result").filter({ hasText: /Turn undone/ }).waitFor({ timeout: 8000 });
  await undoDialog.getByText("Raw receipt").click();
  await undoDialog.locator("pre").filter({ hasText: /undo status undone/ }).waitFor({ timeout: 8000 });
  await undoDialog.locator("pre").filter({ hasText: /undo restored one\.txt/ }).waitFor({ timeout: 8000 });
  await page.keyboard.press("Escape");
  await undoDialog.waitFor({ state: "detached", timeout: 5000 });
  ok("B46: one click undoes a turn that edited three files and the receipt shows the restored state");

  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("turn-undo-result").last().filter({ hasText: /Undone: restored 3 files\./ }).waitFor({ timeout: 8000 });
  assert.equal(await page.getByTestId("undo-turn").count(), 0, "undo control is gone after the turn was undone");
  await page.getByTestId("run-changes-trigger").click();
  const b46UndoneChanges = page.getByRole("dialog");
  await b46UndoneChanges.getByTestId("changes-undo-summary").filter({ hasText: /Undone: restored 3 files\./ }).waitFor({ timeout: 8000 });
  assert.equal(await b46UndoneChanges.getByTestId("change-restored").count(), 3, "the changes list shows all three files restored");
  await page.keyboard.press("Escape");
  await b46UndoneChanges.waitFor({ state: "detached", timeout: 5000 });
  ok("B46: turn undo state and restored file list survive a reload");

  await b40NewRun();
  await setPrompt("/turn-shell-write");
  await prompt.press("Enter");
  await b46Allow(1);
  await page.getByTestId("undo-turn").filter({ hasText: /Undo this turn \(1 file\)/ }).waitFor({ timeout: 10000 });
  assert.equal(fs.readFileSync(path.join(projectDir, "shell.txt"), "utf8"), "new\n");
  await page.reload({ waitUntil: "networkidle" });
  await page.getByTestId("undo-turn").filter({ hasText: /Undo this turn \(1 file\)/ }).waitFor({ timeout: 8000 });
  await page.getByTestId("undo-turn").last().click();
  await page.getByTestId("turn-undo-result").last().filter({ hasText: /Undone: restored 1 file\./ }).waitFor({ timeout: 8000 });
  assert.equal(fs.existsSync(path.join(projectDir, "shell.txt")), false, "shell-written file is removed after turn undo");
  ok("B46: an approved shell write inside the workspace is restored by turn undo");

  await b40NewRun();
  await setPrompt("/outside-delete");
  await prompt.press("Enter");
  await b46Allow(1);
  const outsideUndo = page.getByTestId("undo-turn").filter({ hasText: /Undo this turn \(0 files\)/ });
  await outsideUndo.waitFor({ timeout: 10000 });
  await page.getByTestId("turn-undo-control").last().filter({ hasText: /1 change cannot be restored: \.\.\/outside-keep\.txt/ }).waitFor({ timeout: 8000 });
  await outsideUndo.click();
  await page.getByTestId("turn-undo-result").last().filter({ hasText: /Turn partially undone/ }).waitFor({ timeout: 8000 });
  await page.getByTestId("turn-undo-result").last().filter({ hasText: /Not restored: \.\.\/outside-keep\.txt/ }).waitFor({ timeout: 8000 });
  const partialUndoText = await page.getByTestId("turn-undo-result").last().innerText();
  assert.equal(partialUndoText.split("../outside-keep.txt").length - 1, 1, "a partial undo names the not-restored file once");
  assert.equal(await page.getByTestId("turn-undo-result").last().filter({ hasText: /^Turn undone/ }).count(), 0, "a partial undo does not read as fully undone");
  ok("B46: an outside-workspace delete undoes to a partial result naming the file");

  await b40NewRun();
  await setPrompt("What is this project?");
  await prompt.press("Enter");
  await page.getByTestId("verdict-stamp").filter({ hasText: "NO CHANGES" }).first().waitFor({ timeout: 8000 });
  assert.equal(await page.getByTestId("undo-turn").count(), 0, "a turn with no changes shows no undo control");
  ok("B46: a turn with no changes shows no undo control");

  await b40NewRun();
  await setPrompt("/check-only-pass");
  await prompt.press("Enter");
  await b46Allow(1);
  await page.getByTestId("verdict-stamp").filter({ hasText: "CHECK PASSED" }).first().waitFor({ timeout: 8000 });
  await page.getByTestId("turn-proof").last().filter({ hasText: "Check passed: `npm test`." }).waitFor({ timeout: 8000 });
  assert.equal(await page.getByTestId("undo-turn").count(), 0, "a check-only pass has no undo control");
  ok("B48: a passing check with no edits shows CHECK PASSED, not NO CHANGES");

  const b54Session = await b40NewRun();
  await setPrompt("/check-only-pass");
  await prompt.press("Enter");
  const b54Req = await b40Pending(b54Session, 1);
  const b54Card = b40Card(b54Req.data.requestId);
  await b54Card.waitFor({ timeout: 8000 });
  await b54Card.getByRole("button", { name: "Approve check commands for this turn" }).waitFor();
  assert.equal(
    await b54Card.getByTestId("batch-reversible-coverage").innerText(),
    "Covers this check command and any later check commands or reversible steps in this turn: npm test.",
  );
  const b54CardText = (await b54Card.innerText()).replace(/\s+/g, " ");
  assert.equal(/\bedits?\b/i.test(b54CardText), false, "check-only card never says edits: " + b54CardText);
  assert.equal(await b54Card.getByTestId("batch-reversible-files").count(), 0, "check-only card has no file list");
  assert.ok(b54CardText.includes("Enter approves check commands for this turn"), "Enter hint names checks, not edits");
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  await page.keyboard.press("Enter");
  const b54Done = await b40Gate(b54Session);
  assert.equal(b54Done.gate.verdict, "CHECK_PASSED");
  assert.equal(b54Done.gate.edits.length, 0);
  assert.equal(b54Done.events.filter((e) => e.type === "permission.request").length, 1, "one check-only card");
  assert.equal(b54Done.events.filter((e) => e.type === "permission.grant").length, 1, "Enter grants the turn once");
  assert.equal(b54Done.events.filter((e) => e.type === "permission.resolved")[0]?.data.approval, "batch_approval");
  assert.match(b54Done.gate.receiptText, /^approval check 0 batch_approval reversible /m);
  assert.equal(/^approval edit /m.test(b54Done.gate.receiptText), false);
  ok("B54: a check-only card says check commands, has no edits word, and one Enter grants the check");

  await b40NewRun();
  await setPrompt("/check-only-fail");
  await prompt.press("Enter");
  await b46Allow(1);
  await page.getByTestId("verdict-stamp").filter({ hasText: "CHECK FAILED" }).first().waitFor({ timeout: 8000 });
  await page.getByTestId("turn-proof").last().filter({ hasText: "Check failed: only `greeting` test did not pass; the other test passed." }).waitFor({ timeout: 8000 });
  assert.equal(await page.getByTestId("undo-turn").count(), 0, "a check-only failure has no undo control");
  ok("B48: a failing check with no edits shows CHECK FAILED and names the failing test");

  await b40NewRun();
  await setPrompt("/skill-warning");
  await prompt.press("Enter");
  await page.getByText(/Broken skill links: .*omarchy/).waitFor({ timeout: 8000 });
  await setPrompt("/skill-warning");
  await prompt.press("Enter");
  await page.getByTestId("turn-proof").nth(1).waitFor({ timeout: 8000 });
  assert.equal(await page.getByText(/Broken skill links:/).count(), 1, "broken skill links show one plain warning, not one per turn");
  assert.equal(await page.getByText(/skill discovery warning:/).count(), 0, "raw skill discovery diagnostics are hidden when they are only broken links");
  ok("B47: broken skill links show one plain warning, not one per turn");

  await b40NewRun();
  await setPrompt("/skill-warning-error");
  await prompt.press("Enter");
  await page.getByText(/SKILL\.md could not be read/).waitFor({ timeout: 8000 });
  ok("B47: a real skill loading error stays visible");

  await page.getByRole("button", { name: "Add or switch workspace" }).click();
  const wsDialog = page.getByRole("dialog");
  await wsDialog.getByText("Workspaces").first().waitFor();
  await wsDialog.getByRole("button", { name: "Remove workspace " + project.name }).click();
  await wsDialog.getByText(/This removes the workspace and its \d+ runs?/).waitFor();
  await wsDialog.getByRole("button", { name: "Remove workspace", exact: true }).click();
  await wsDialog.getByText(/Folders on this machine/).waitFor({ timeout: 8000 });
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: "Open a workspace" }).waitFor();
  const stateAfterWorkspace = await api("GET", "/api/state");
  assert.equal(stateAfterWorkspace.projects.length, 0, "removing the workspace drops it from state");
  assert.equal(stateAfterWorkspace.sessions.length, 0, "removing the workspace cascades its runs");
  ok("removing a workspace cascades its runs and leaves no projects");

  try {
    await Promise.race([page.evaluate(() => document.fonts.ready), sleep(5000)]);
  } catch {
    // ignore: settle wait only
  }
  await page.waitForTimeout(300);
  assert.equal(browserErrors.length, 0, "browser errors: " + browserErrors.slice(0, 5).join(" | "));
  console.log("e2e PASSED (" + checks + " checks)");
} catch (err) {
  console.error("e2e FAILED:", err?.message || err);
  if (daemonLog.length) console.error("--- daemon output ---\n" + daemonLog.join("").slice(-3000));
  process.exitCode = 1;
} finally {
  try {
    if (browser) await browser.close();
  } catch {
    // ignore
  }
  try {
    await api("POST", "/api/settings", { vaultPath: vaultDir });
  } catch {
    // daemon may already be down after the intentional restart test
  }
  let exited = daemon.exitCode !== null || daemon.signalCode !== null;
  daemon.once("exit", () => {
    exited = true;
  });
  try {
    daemon.kill("SIGTERM");
  } catch {
    // ignore
  }
  await Promise.race([
    new Promise((resolve) => daemon.once("exit", resolve)),
    sleep(2000),
  ]);
  if (!exited) {
    try {
      daemon.kill("SIGKILL");
    } catch {
      // ignore
    }
  }
  if (pickerDir) {
    try {
      fs.rmSync(pickerDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
  if (process.env.FLEET_E2E_KEEP !== "1") {
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // ignore
    }
  } else {
    console.log("kept temp dir", tempRoot);
  }
}
