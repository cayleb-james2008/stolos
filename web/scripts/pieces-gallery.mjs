// Builds every piece onto one page, outside dist, and photographs it: node scripts/pieces-gallery.mjs [out-folder]
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { chromium } from "playwright-core";
import { build } from "vite";
import { serve } from "./pieces-gallery/serve.mjs";

const web = path.join(import.meta.dirname, "..");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "pieces-"));
const shots = path.resolve(process.argv[2] ?? path.join(web, "..", "shots-pieces"));
fs.mkdirSync(shots, { recursive: true });

await build({
  configFile: false,
  logLevel: "warn",
  root: path.join(web, "scripts", "pieces-gallery"),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.join(web, "src") } },
  build: { outDir: out, emptyOutDir: true, chunkSizeWarningLimit: 2000 },
});

const server = http.createServer(serve(out));
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = "http://127.0.0.1:" + server.address().port + "/";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/lib/chromium/chromium" });
const problems = [];
try {
  for (const theme of ["light", "dark"])
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, colorScheme: theme, reducedMotion: "reduce" });
      page.on("pageerror", (e) => problems.push(e.message));
      page.on("console", (m) => m.type() === "error" && !m.text().includes("404") && problems.push(m.text()));
      await page.addInitScript((t) => document.addEventListener("DOMContentLoaded", () => (document.documentElement.dataset.theme = t)), theme);
      await page.goto(url, { waitUntil: "networkidle" });
      // Lazy pictures and frames load as they come near.
      for (let y = 0; y < (await page.evaluate(() => document.body.scrollHeight)); y += 600) await page.evaluate((to) => scrollTo(0, to), y).then(() => page.waitForTimeout(30));
      // Frames outside the window are not painted, so the window is made as tall as the page.
      await page.setViewportSize({ width, height: await page.evaluate(() => document.body.scrollHeight) });
      await page.waitForTimeout(700);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (wide > 0) problems.push(width + " " + theme + ": scrolls sideways by " + wide + ": " + await page.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest("[role=region]") && !(e.parentElement.getBoundingClientRect().right > innerWidth + 1)).map((e) => e.closest("section").id + " " + e.tagName + " " + String(e.className).slice(0, 80)).slice(0, 6).join("; ")));
      for (const section of await page.locator("main > section").all()) {
        const id = await section.getAttribute("id");
        await section.screenshot({ path: path.join(shots, id + "-" + width + "-" + theme + ".png"), animations: "disabled" });
      }
      await page.close();
    }
} finally {
  await browser.close();
  server.close();
  fs.rmSync(out, { recursive: true, force: true });
}
console.log(problems.length ? [...new Set(problems)].join("\n") : "no page errors");
console.log(shots);
if (problems.length) process.exitCode = 1;
