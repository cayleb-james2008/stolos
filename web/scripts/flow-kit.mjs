// What the flows share: the built app in a browser, made-up runs behind it, and the ways to use it as a person would.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { fixtureServer } from "./fixture-server.mjs";

// Without one of these, playwright-core uses the browser it downloaded (as on CI).
const EXECUTABLE = process.env.CHROMIUM ?? ["/usr/lib/chromium/chromium"].find((p) => fs.existsSync(p));
export const server = fixtureServer();
server.use("fix-verified");
export const url = await server.listen();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-flows-"));
const context = await chromium.launchPersistentContext(profile, { executablePath: EXECUTABLE || undefined, viewport: { width: 1440, height: 900 } });
let failed = 0;

/** One thing he does, start to end. Fails on an error in the console too, unless it is `expected`. */
export async function flow(name, fixture, run, { still = false, expected = /$^/ } = {}) {
  // ONLY="a part of its name|another" runs just those.
  if (process.env.ONLY && !process.env.ONLY.split("|").some((part) => name.includes(part))) return;
  server.use(fixture);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  // Each begins with its own run, whichever one was open last, no tab chosen in any and nothing typed.
  await page.addInitScript(() => window !== window.top || sessionStorage.length || (localStorage.removeItem("stolos.run"), localStorage.removeItem("stolos.panel-tabs"), localStorage.removeItem("stolos.unsent"), sessionStorage.setItem("begun", "yes")));
  if (still) await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && !expected.test(m.text()) && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  const calls = [];
  page.on("request", (r) => r.method() === "POST" && calls.push([new URL(r.url()).pathname, r.postDataJSON()]));
  try {
    await page.goto(url);
    await page.locator("textarea").waitFor();
    const note = await run(page, calls);
    assert.deepEqual(errors, []);
    console.log("ok   " + name + (note ? " (" + note + ")" : ""));
  } catch (e) {
    failed++;
    console.log("FAIL " + name + ": " + e.message.split("\n").slice(0, process.env.ONLY ? 30 : 3).join(" "));
  }
  // A request a flow left unanswered must not hold up the rest.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.close();
}

export const sent = (calls, end) => calls.find(([p]) => p.endsWith(end))?.[1];
export const box = (page) => page.getByRole("textbox", { name: "Message" });
/** Opens a run from the list on the left. */
export const go = (page, title) => page.getByRole("navigation").getByRole("button", { name: new RegExp("(?<!Options for )" + title, "i") }).click();
export const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
/** How far the chat's scroll position moved in each frame while something happened, and how long that frame took. */
export const steps = async (page, what, during) => {
  await page.evaluate((what) => {
    const view = document.querySelector('[aria-label="Conversation"]');
    const seen = (window.__steps = []);
    let [at, then] = [view[what], performance.now()];
    const look = () => {
      const [now, time] = [view[what], performance.now()];
      seen.push([now - at, time - then]);
      [at, then] = [now, time];
      if (window.__steps === seen) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, what);
  await during();
  return page.evaluate(() => { const seen = window.__steps; window.__steps = null; return seen; });
};
/** Opened by hand the panel stays for the next runs too. */
export const panel = async (page) => {
  const side = page.getByRole("complementary");
  const show = page.getByRole("button", { name: /Show the side panel/ });
  // With a plan or a crew it comes by itself, also between a look and a click: then there is nothing left to press.
  for (let i = 0; i < 20 && !(await side.isVisible()); i++) await show.click({ timeout: 250 }).catch(() => {});
  await side.waitFor();
};
/** Opens the side on one of its tabs, as he does: the button, then the tab. */
export const tool = async (page, name) => {
  await panel(page);
  await page.getByRole("tab", { name: new RegExp("^" + name) }).click();
};

/** Closes everything. True when no flow failed. */
export async function done() {
  await context.close();
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
  return !failed;
}
