#!/usr/bin/env node
// Seeded 390px screenshot check for the B12 policy label in the ChatHeader meta row.
// Boots an isolated fake-fx daemon (temp data + workspace), runs a write that asks for permission,
// approves it so a permission.resolved policy decision is recorded, then opens the run at
// 390x844 light/dark and checks the Policy label renders on one meta row without wrapping.
// Writes screenshots to web/.shots/policy-label-390-{light,dark}.png. Never touches :4780.
// Usage: npm run design:label-check   (or: node web/scripts/policy-label-check.mjs)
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

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-policy-label-"));
const dataDir = path.join(tempRoot, "data");
const wsDir = path.join(tempRoot, "workspace");
fs.mkdirSync(wsDir, { recursive: true });
fs.writeFileSync(path.join(wsDir, "README.md"), "# Policy label check\n");
const port = await freePort();
const base = "http://127.0.0.1:" + port;

const daemon = spawn(process.execPath, [path.join(repoDir, "server", "src", "main.ts")], {
  cwd: repoDir,
  env: {
    ...process.env,
    FLEET_IDE_PORT: String(port),
    FLEET_IDE_DATA: dataDir,
    FLEET_IDE_FX: fakeFx,
    FLEET_IDE_WEB: dist,
    FLEET_IDE_IDLE_MS: "0",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let daemonLog = "";
daemon.stdout.on("data", (d) => (daemonLog += d));
daemon.stderr.on("data", (d) => (daemonLog += d));

async function api(method, pathname, body) {
  const res = await fetch(base + pathname, {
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

let browser;
try {
  let healthy = false;
  for (let i = 0; i < 100; i++) {
    try {
      await api("GET", "/api/health");
      healthy = true;
      break;
    } catch {
      await sleep(100);
    }
  }
  if (!healthy) throw new Error("daemon did not become healthy\n" + daemonLog.slice(-2000));

  const project = (await api("POST", "/api/projects", { path: wsDir })).project;
  const session = (await api("POST", "/api/sessions", { projectId: project.id })).session;
  await api("POST", `/api/sessions/${session.id}/prompt`, { text: "/fs-write" });
  const resolved = new Set();
  let sawPolicy = false;
  for (let i = 0; i < 120; i++) {
    const r = await api("GET", `/api/sessions/${session.id}`);
    const events = r.events || [];
    for (const e of events) if (e.type === "permission.resolved") resolved.add(e.data.requestId);
    const pending = events.find((e) => e.type === "permission.request" && !resolved.has(e.data.requestId));
    if (pending) {
      const opts = pending.data.options || [];
      const pick = opts.find((o) => o.kind === "allow_once") || opts[0];
      await api("POST", `/api/sessions/${session.id}/permission`, {
        requestId: pending.data.requestId,
        optionId: pick?.optionId ?? null,
      });
      resolved.add(pending.data.requestId);
      await sleep(150);
      continue;
    }
    sawPolicy = events.some((e) => e.type === "permission.resolved" && typeof e.data.source === "string");
    if (sawPolicy && events.some((e) => e.type === "turn.ended") && events.some((e) => e.type === "gate")) break;
    await sleep(150);
  }
  assert.equal(sawPolicy, true, "seeded run must record a permission.resolved policy decision");

  const shots = path.join(webDir, ".shots");
  fs.mkdirSync(shots, { recursive: true });
  browser = await chromium.launch({ headless: true, executablePath: chromePath });
  let checks = 0;
  for (const scheme of ["light", "dark"]) {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      colorScheme: scheme,
      deviceScaleFactor: 1,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    await page.goto(base, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const label = page.getByTestId("policy-label");
    await label.waitFor({ timeout: 8000 });
    const m = await page.evaluate(() => {
      const lab = document.querySelector('[data-testid="policy-label"]');
      const meta = document.querySelector('[data-answers="5"]');
      const lr = lab.getBoundingClientRect();
      const mr = meta.getBoundingClientRect();
      const span = lab.querySelector("span");
      const sr = span?.getBoundingClientRect();
      const kids = [...meta.children].filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, center: (r.top + r.bottom) / 2, left: r.left, right: r.right, text: (el.textContent || "").trim() };
      });
      return {
        text: (lab.textContent || "").trim(),
        label: { top: lr.top, bottom: lr.bottom, left: lr.left, right: lr.right, width: lr.width, height: lr.height },
        span: { width: sr?.width ?? 0, height: sr?.height ?? 0, scrollWidth: span?.scrollWidth ?? 0, clientWidth: span?.clientWidth ?? 0 },
        meta: { top: mr.top, bottom: mr.bottom, width: mr.width, height: mr.height, scrollWidth: meta.scrollWidth, clientWidth: meta.clientWidth },
        viewportWidth: innerWidth,
        kids,
      };
    });
    assert.match(m.text, /^Policy: (Rattle core · [0-9a-f]{8}|mirror)$/, "policy label text");
    assert.ok(m.label.left >= 0 && m.label.right <= m.viewportWidth + 0.5, `${scheme}: policy label is inside the 390px viewport`);
    assert.ok(m.span.scrollWidth <= m.span.clientWidth + 1, `${scheme}: policy label text is not truncated`);
    assert.ok(m.meta.height <= 26, `${scheme}: meta row stays on one line (height ${m.meta.height}px, expected <= 26px)`);
    const centers = m.kids.map((k) => k.center);
    assert.ok(Math.max(...centers) - Math.min(...centers) <= 2, `${scheme}: meta row items share one line (centers spread ${(Math.max(...centers) - Math.min(...centers)).toFixed(1)}px)`);
    assert.ok(m.meta.scrollWidth <= m.meta.clientWidth + 1, `${scheme}: meta row does not overflow horizontally`);
    await page.screenshot({ path: path.join(shots, `policy-label-390-${scheme}.png`), clip: { x: 0, y: 0, width: 390, height: 260 } });
    console.log(`ok   policy label 390 ${scheme}: "${m.text}" label ${Math.round(m.label.width)}x${Math.round(m.label.height)} inside one meta row (${Math.round(m.meta.height)}px)`);
    checks += 1;
    await ctx.close();
  }
  console.log(`policy-label-check PASSED (${checks} checks, screenshots in web/.shots/policy-label-390-light.png and -dark.png)`);
} catch (err) {
  console.error("policy-label-check FAILED:", String(err?.message || err));
  if (daemonLog) console.error(daemonLog.slice(-2000));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  daemon.kill("SIGTERM");
  await sleep(250);
  try {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  } catch {
    // ignore cleanup races
  }
}
