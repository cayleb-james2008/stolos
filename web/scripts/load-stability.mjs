#!/usr/bin/env node
// Repeated-load first-paint check for Fleet IDE (product mode).
// Boots an isolated daemon with the fake fx engine, seeds one completed /compact run,
// then loads the seeded page 20 times at 1440-light, 390-light and 1440-dark and asserts
// the visible enabled control list is identical every time. It also checks that a brief
// event-stream disconnect and a slow model/config response do not add, remove or reorder
// composer controls.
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
    ? fs.readdirSync(cache)
        .filter((d) => /^chromium-\d+$/.test(d))
        .sort((x, y) => y.slice(9) - x.slice(9))
        .flatMap((d) => ["chrome-linux64", "chrome-linux"].map((o) => path.join(cache, d, o, "chrome")))
    : [];
  return [process.env.CHROME_PATH, "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", ...cached].find((p) => p && fs.existsSync(p));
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
const CONTROLS = 'button,[role="button"],[role="tab"],[role="switch"],[role="checkbox"],[role="menuitem"],summary,a[href^="#"]';
const markControls = (page) =>
  page.evaluate((sel) => {
    const names = [];
    for (const el of document.querySelectorAll(sel)) {
      if (el.closest('[data-sonner-toaster],[inert],[aria-hidden="true"]') || el.matches(":disabled,[aria-disabled=\"true\"]")) continue;
      if (el.matches('[aria-selected="true"],[aria-pressed="true"],[aria-checked="true"],[aria-current]:not([aria-current="false"])')) continue;
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      names.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40));
    }
    return names;
  }, CONTROLS);
const controlList = (names) => names.join(" | ");
const firstDiff = (a, b) => {
  let i = 0;
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
  return { i, a: a[i] ?? "missing", b: b[i] ?? "missing" };
};

let tempRoot = null;
const port = await freePort();
const base = "http://127.0.0.1:" + port + "/";
let daemon = null;
let browser = null;
let failures = 0;
const fail = (message) => {
  failures++;
  console.error("FAIL " + message);
};
const ok = (message) => console.log("ok   " + message);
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
  if (!res.ok) throw new Error(method + " " + pathname + " -> " + res.status + " " + ((json && json.error) || text));
  return json;
}

const configs = [
  { name: "1440-light", width: 1440, height: 900, scheme: "light" },
  { name: "390-light", width: 390, height: 844, scheme: "light" },
  { name: "1440-dark", width: 1440, height: 900, scheme: "dark" },
];
const LOADS = 20;

try {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-load-stability-"));
  const projectDir = path.join(tempRoot, "workspace");
  const dataDir = path.join(tempRoot, "data");
  const vaultDir = path.join(tempRoot, "vault");
  fs.mkdirSync(projectDir, { recursive: true });
  fs.mkdirSync(vaultDir, { recursive: true });
  daemon = spawn(process.execPath, [path.join(repoDir, "server", "src", "main.ts")], {
    cwd: repoDir,
    env: {
      ...process.env,
      FLEET_IDE_PORT: String(port),
      FLEET_IDE_DATA: dataDir,
      FLEET_IDE_FX: fakeFx,
      FLEET_IDE_VAULT: vaultDir,
      FLEET_IDE_WEB: dist,
      FLEET_IDE_IDLE_MS: "0",
    },
    stdio: ["ignore", "ignore", "ignore"],
  });
  let healthy = false;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(base + "api/health")).ok) {
        healthy = true;
        break;
      }
    } catch {
      // starting
    }
    await sleep(100);
  }
  assert.ok(healthy, "daemon did not become healthy");
  const project = (await api("POST", "/api/projects", { path: projectDir })).project;
  const session = (await api("POST", "/api/sessions", { projectId: project.id })).session;
  await api("POST", "/api/sessions/" + session.id + "/prompt", { text: "/compact" });
  let ended = false;
  for (let i = 0; i < 80; i++) {
    const s = await api("GET", "/api/sessions/" + session.id);
    if (s.events.some((e) => e.type === "turn.ended")) {
      ended = true;
      break;
    }
    await sleep(100);
  }
  assert.ok(ended, "seeded /compact turn did not end");

  browser = await chromium.launch({ headless: true, executablePath: chromePath });
  const baselines = new Map();

  // 1. Repeated loads: the visible enabled control list must be one list on every load.
  for (const cfg of configs) {
    const ctx = await browser.newContext({
      viewport: { width: cfg.width, height: cfg.height },
      colorScheme: cfg.scheme,
      deviceScaleFactor: 1,
      hasTouch: cfg.width < 500,
    });
    const page = await ctx.newPage();
    const seen = [];
    for (let i = 0; i < LOADS; i++) {
      if (i === 0) await page.goto(base, { waitUntil: "networkidle" });
      else await page.reload({ waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      seen.push(await markControls(page));
    }
    const distinct = new Map();
    for (const names of seen) {
      const k = controlList(names);
      distinct.set(k, (distinct.get(k) || 0) + 1);
    }
    const first = seen[0];
    if (distinct.size !== 1) {
      const other = [...distinct.keys()].find((k) => k !== controlList(first));
      const otherNames = other.split(" | ");
      const d = firstDiff(first, otherNames);
      fail(`${cfg.name}: ${LOADS} loads produced ${distinct.size} control lists; control ${d.i}: "${d.a}" then "${d.b}"`);
    }
    for (const label of ["Attach image", "Change model or permission mode"]) {
      if (!first.includes(label)) fail(`${cfg.name}: composer control "${label}" is missing on first paint: ${controlList(first)}`);
    }
    baselines.set(cfg.name, first);
    ok(`${cfg.name}: ${LOADS} loads, ${distinct.size} control list (${first.length} controls)`);
    await ctx.close();
  }

  // 2. A brief event-stream disconnect must not disable/remove the attach control or reorder controls.
  for (const cfg of configs) {
    const ctx = await browser.newContext({
      viewport: { width: cfg.width, height: cfg.height },
      colorScheme: cfg.scheme,
      deviceScaleFactor: 1,
      hasTouch: cfg.width < 500,
    });
    const page = await ctx.newPage();
    await page.route("**/api/events", (route) => route.abort("failed"));
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.getByLabel("Prompt").waitFor({ state: "visible", timeout: 8000 });
    await page.getByRole("alert").filter({ hasText: /Connection to the Fleet daemon was lost/ }).waitFor({ timeout: 8000 });
    const names = await markControls(page);
    const expected = baselines.get(cfg.name);
    if (controlList(names) !== controlList(expected)) {
      const d = firstDiff(expected, names);
      fail(`${cfg.name}: while the event stream is disconnected, control ${d.i}: "${d.a}" then "${d.b}"`);
    } else {
      ok(`${cfg.name}: disconnected event stream keeps the same ${names.length} controls`);
    }
    await ctx.close();
  }

  // 3. Slow model/permission state: the model control renders from the start with a known
  // default label, then updates its label in place; it is never absent or swapped.
  for (const cfg of configs) {
    const ctx = await browser.newContext({
      viewport: { width: cfg.width, height: cfg.height },
      colorScheme: cfg.scheme,
      deviceScaleFactor: 1,
      hasTouch: cfg.width < 500,
    });
    const page = await ctx.newPage();
    let releaseAttach = () => {};
    const attachGate = new Promise((resolve) => {
      releaseAttach = resolve;
    });
    await page.route("**/api/**", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname === "/api/state") {
        const res = await route.fetch();
        const json = await res.json();
        for (const s of json.sessions || []) {
          delete s.model;
          delete s.provider;
        }
        await route.fulfill({ response: res, body: JSON.stringify(json), headers: { ...res.headers(), "content-type": "application/json" } });
        return;
      }
      if (url.pathname === "/api/sessions/" + session.id && req.method() === "GET") {
        const res = await route.fetch();
        const json = await res.json();
        if (json.session) {
          delete json.session.model;
          delete json.session.provider;
        }
        for (const ev of [...(json.events || []), ...(json.metaEvents || [])]) {
          if (ev && ev.data && typeof ev.data === "object") delete ev.data.configOptions;
        }
        await route.fulfill({ response: res, body: JSON.stringify(json), headers: { ...res.headers(), "content-type": "application/json" } });
        return;
      }
      if (url.pathname === "/api/sessions/" + session.id + "/attach" && req.method() === "POST") {
        await attachGate;
        await route.continue();
        return;
      }
      await route.continue();
    });
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.getByLabel("Prompt").waitFor({ state: "visible", timeout: 8000 });
    await page.getByRole("button", { name: "Attach image" }).waitFor({ state: "visible", timeout: 4000 });
    const before = await markControls(page);
    const modelButton = page.getByRole("button", { name: "Change model or permission mode" });
    const modelBefore = (await modelButton.count()) ? (await modelButton.innerText()).replace(/\s+/g, " ").trim() : null;
    releaseAttach();
    await page.getByRole("button", { name: "Change model or permission mode" }).waitFor({ state: "visible", timeout: 4000 }).catch(() => {});
    await page.waitForFunction(() => {
      const b = document.querySelector('button[aria-label="Change model or permission mode"]');
      return Boolean(b && /gpt-6-luna/.test(b.textContent || ""));
    }, null, { timeout: 5000 }).catch(() => {});
    const after = await markControls(page);
    const modelAfter = (await modelButton.count()) ? (await modelButton.innerText()).replace(/\s+/g, " ").trim() : null;
    if (controlList(before) !== controlList(after)) {
      const d = firstDiff(before, after);
      fail(`${cfg.name}: slow model state changes control ${d.i}: "${d.a}" then "${d.b}"`);
    } else if (modelBefore !== "Model · Auto") {
      fail(`${cfg.name}: first-paint model control label was "${modelBefore}" not the default "Model · Auto"`);
    } else if (modelAfter !== "codex / gpt-6-luna · Auto") {
      fail(`${cfg.name}: model control did not update its label in place (got "${modelAfter}")`);
    } else {
      ok(`${cfg.name}: slow model state keeps ${before.length} controls; label "${modelBefore}" -> "${modelAfter}" in place`);
    }
    await ctx.close();
  }
} finally {
  if (browser) await browser.close().catch(() => {});
  const stopped = () => Boolean(daemon && (daemon.exitCode !== null || daemon.signalCode !== null));
  if (daemon && !stopped()) {
    daemon.kill("SIGTERM");
    for (let i = 0; i < 40 && !stopped(); i++) await sleep(100);
    if (!stopped()) {
      daemon.kill("SIGKILL");
      for (let i = 0; i < 20 && !stopped(); i++) await sleep(100);
    }
  }
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
}

if (failures) {
  console.error(`\nload-stability FAILED with ${failures} problem(s)`);
  process.exit(1);
}
console.log(`\nload-stability PASSED: ${LOADS} loads x 3 configs, disconnected stream, and slow model state keep the same composer controls`);
