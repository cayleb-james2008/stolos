// Screenshots of the built app with made-up runs, and a failure for anything broken in them.
//   node scripts/shots.mjs [out folder] [name filter]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { fixtureServer } from "./fixture-server.mjs";
import { inspect } from "./page-checks.mjs";
import { SCENES } from "./scenes.mjs";

// The system browser's own binary, not the wrapper that starts his daily browser with a debugging port.
// Without one of these, playwright-core uses the browser it downloaded (as on CI).
const EXECUTABLE = process.env.CHROMIUM ?? ["/usr/lib/chromium/chromium"].find((p) => fs.existsSync(p));
const OUT = path.resolve(process.argv[2] || "shots");
const FILTER = process.argv[3] || "";
const SIZES = { wide: [1440, 900], mid: [1100, 800], phone: [390, 844] };
fs.mkdirSync(OUT, { recursive: true });

const server = fixtureServer();
server.use("empty");
const url = await server.listen();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-shots-"));
const failures = [];
let count = 0;

try {
  for (const theme of ["light", "dark"]) {
    for (const [size, [width, height]] of Object.entries(SIZES)) {
      const phone = size === "phone";
      const context = await chromium.launchPersistentContext(path.join(profile, theme + size), { executablePath: EXECUTABLE || undefined, viewport: { width, height }, colorScheme: theme, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });
      for (const scene of SCENES) {
        const name = [scene.name, size, theme].join("-");
        if (!name.includes(FILTER) || (scene.sizes && !scene.sizes.includes(size))) continue;
        server.use(scene.fixture);
        const page = await context.newPage();
        page.setDefaultTimeout(8000);
        const began = Date.now();
        const errors = [];
        page.on("console", (m) => m.type() === "error" && !scene.expected?.test(m.text()) && errors.push(m.text()));
        page.on("pageerror", (e) => errors.push(e.message));
        try {
          // Each picture begins as new: no words, no opened side from the one before.
          await page.addInitScript(() => localStorage.clear());
          await page.goto(url);
          await page.locator("textarea").waitFor();
          await scene.act?.(page, { size, server });
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(250);
          await page.screenshot({ path: path.join(OUT, name + ".png") });
          errors.push(...(await page.evaluate(inspect)));
        } catch (e) {
          errors.push(e.message.split("\n")[0]);
        }
        count++;
        if (process.env.TIMES) console.log(name + " " + (Date.now() - began) + " ms");
        if (errors.length) failures.push(name + ": " + [...new Set(errors)].slice(0, 4).join(" | "));
        await page.close();
      }
      await context.close();
    }
  }
} finally {
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}

console.log(count + " screenshots in " + OUT);
if (failures.length) {
  console.error(failures.length + " with problems:\n" + failures.join("\n"));
  process.exitCode = 1;
}
