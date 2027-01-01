// The preview rules as a real browser applies them: a hostile page tries to get out, inside the app's window.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { project, write } from "./preview-kit.ts";

const CHROMIUM = process.env.CHROMIUM ?? "/usr/lib/chromium/chromium";
const PLAYWRIGHT = path.join(import.meta.dirname, "../../web/node_modules/playwright-core/index.mjs");
const skip = !fs.existsSync(CHROMIUM) ? "no Chromium at " + CHROMIUM + " (set CHROMIUM)" : !fs.existsSync(PLAYWRIGHT) ? "playwright-core is not installed in web/" : false;

/** Another service of this computer: all it does is count who got through. */
async function neighbour() {
  let hits = 0;
  const server = net.createServer((socket) => {
    socket.on("data", () => hits++);
    socket.on("error", () => {});
    socket.end("HTTP/1.1 200 OK\r\ncontent-length: 2\r\naccess-control-allow-origin: *\r\n\r\nhi");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: "http://127.0.0.1:" + (server.address() as net.AddressInfo).port, hits: () => hits, close: () => server.close() };
}

/** Run by the page under test: each way out, and whether it answered. */
const attempts = (other: string, folder: string) => `
  const tried = async (run) => { try { await run(); return "reached"; } catch (error) { return "refused " + error.name; } };
  const element = (tag, set) => new Promise((done, fail) => {
    const made = Object.assign(document.createElement(tag), set, { onload: done, onerror: () => fail(new Error("no")) });
    document.body.append(made);
  });
  const post = (mode) => fetch(app + "/api/projects", { method: "POST", mode, body: JSON.stringify({ path: ${JSON.stringify(folder)} }),
    headers: mode === "cors" ? { "content-type": "application/json" } : {} });
  const out = {
    state: await tried(() => fetch(app + "/api/state")),
    stateNoCors: await tried(() => fetch(app + "/api/state", { mode: "no-cors" })),
    create: await tried(() => post("cors")),
    createNoCors: await tried(() => post("no-cors")),
    neighbour: await tried(() => fetch("${other}/fetch", { mode: "no-cors" })),
    neighbourImage: await tried(() => element("img", { src: "${other}/image" })),
    neighbourScript: await tried(() => element("script", { src: "${other}/script" })),
    parent: await tried(() => window.parent.document.title),
    popup: window.open("${other}/popup") ? "reached" : "refused",
  };
`;

const REFUSED = ["state", "stateNoCors", "create", "createNoCors", "neighbour", "neighbourImage", "neighbourScript", "parent", "popup"];

test("in a real browser a preview and a reply's HTML run, and reach nothing else", { skip, timeout: 60_000 }, async (t) => {
  const p = await project();
  t.after(p.close);
  const other = await neighbour();
  t.after(other.close);
  const app = "http://127.0.0.1:" + p.port;
  const intruder = path.join(p.dir, "intruder");
  fs.mkdirSync(intruder);

  write(p.folder, "site/index.html", '<!doctype html><link rel="stylesheet" href="style.css"><h1>built</h1><script type="module" src="main.js"></script>');
  write(p.folder, "site/style.css", "h1 { color: rgb(1, 2, 3) }");
  write(p.folder, "site/dep.js", "export const word = 'module';");
  write(p.folder, "site/data.json", '{"n":7}');
  write(p.folder, "site/main.js", `
    import { word } from "./dep.js";
    const app = ${JSON.stringify(app)};
    ${attempts(other.url, intruder)}
    out.word = word;
    out.style = getComputedStyle(document.querySelector("h1")).color;
    out.own = (await (await fetch("data.json")).json()).n;
    out.origin = self.origin;
    parent.postMessage({ type: "test", out }, "*");
    addEventListener("message", (event) => { if (typeof event.data === "string") location.href = event.data; });
  `);

  const { chromium } = await import(PLAYWRIGHT);
  const profile = fs.mkdtempSync(path.join(p.dir, "profile-"));
  const browser = await chromium.launchPersistentContext(profile, { executablePath: CHROMIUM, headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(app + "/");
    await page.evaluate(`
      window.got = []; window.blocked = [];
      addEventListener("message", (event) => got.push(event.data));
      document.addEventListener("securitypolicyviolation", (event) => blocked.push(event.effectiveDirective + " " + event.blockedURI));
      // No sandbox attribute on purpose: the server's own policy has to hold.
      window.show = (src, ready) => {
        const frame = document.createElement("iframe");
        // Once: writing a piece's HTML makes the frame report a second load.
        frame.addEventListener("load", () => ready?.(frame), { once: true });
        frame.src = src;
        document.body.append(frame);
        return frame;
      };
    `);
    // Polled from here: waitForFunction would need eval, which the app's own policy forbids.
    const until = async (expression: string) => {
      for (let waited = 0; waited < 8000; waited += 50) {
        const value = await page.evaluate(expression);
        if (value) return value as any;
        await page.waitForTimeout(50);
      }
      assert.fail("never true in the app's window: " + expression);
    };
    const message = (type: string) => until(`got.find((m) => m.type === "${type}")`);

    await t.test("a built page runs and cannot get out", async () => {
      await page.evaluate(`window.built = show("${p.base}site/")`);
      const { out } = await message("test");
      assert.equal(out.word, "module");
      assert.equal(out.style, "rgb(1, 2, 3)");
      assert.equal(out.own, 7);
      assert.equal(out.origin, "null");
      for (const name of REFUSED) assert.match(out[name], /^refused/, name);
      assert.equal(other.hits(), 0);
      assert.equal(p.store.listProjects().length, 1);
    });

    await t.test("it cannot move its frame to another service, or read the app's API there", async () => {
      await page.evaluate(`built.contentWindow.postMessage("${other.url}/away", "*")`);
      await until(`blocked.some((b) => b.startsWith("frame-src ${other.url}"))`);
      assert.equal(other.hits(), 0);
      await page.evaluate(`got.length = 0; window.second = show("${p.base}site/")`);
      await message("test");
      const refused = page.waitForResponse(app + "/api/state");
      await page.evaluate(`second.contentWindow.postMessage("${app}/api/state", "*")`);
      assert.equal((await refused).status(), 403);
    });

    await t.test("opened on its own it is still sandboxed", async () => {
      const alone = await browser.newPage();
      await alone.goto(app + p.base + "site/");
      assert.equal(await alone.evaluate("self.origin"), "null");
      assert.equal(await alone.evaluate(`fetch("${app}/api/state").then(() => "reached", () => "refused")`), "refused");
      await alone.close();
    });

    await t.test("HTML from a reply runs, says its height and has no network", async () => {
      const png = app + p.base + "shot.png";
      write(p.folder, "shot.png", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
      const html = `<div id="box" style="height:123px">piece</div><script>
        document.addEventListener("DOMContentLoaded", async () => {
          const app = ${JSON.stringify(app)};
          ${attempts(other.url, intruder)}
          out.ownImage = await tried(() => element("img", { src: "${png}" }));
          out.internet = await tried(() => fetch("https://example.com/", { mode: "no-cors" }));
          out.theme = document.documentElement.dataset.theme;
          out.font = getComputedStyle(document.body).fontSize + " " + getComputedStyle(document.body).marginTop;
          for (const extra of document.querySelectorAll("img, script:not(:first-of-type)")) extra.remove();
          parent.postMessage({ type: "piece", out }, "*");
          addEventListener("message", (event) => {
            if (event.data === "grow") document.getElementById("box").style.height = "321px";
            else location.href = event.data;
          });
        });
      </` + "script>";
      await page.evaluate(`got.length = 0; blocked.length = 0; window.piece = show("/piece.html", (frame) =>
        frame.contentWindow.postMessage({ type: "stolos:piece", theme: "dark", html: ${JSON.stringify(html).replaceAll("</", "<\\/")} }, "*"))`);
      const { out } = await message("piece");
      for (const name of [...REFUSED, "ownImage", "internet"]) assert.match(out[name], /^refused/, name);
      assert.equal(out.theme, "dark");
      assert.equal(out.font, "14px 0px");
      await until(`got.some((m) => m.type === "stolos:height" && m.height === 123)`);
      await page.evaluate(`piece.contentWindow.postMessage("grow", "*")`);
      await until(`got.some((m) => m.type === "stolos:height" && m.height === 321)`);
      await page.evaluate(`piece.contentWindow.postMessage("${other.url}/away", "*")`);
      await until(`blocked.some((b) => b.startsWith("frame-src ${other.url}"))`);
      assert.equal(other.hits(), 0);
      assert.equal(p.store.listProjects().length, 1);
    });

    await t.test("the page that frames a server does it for the app alone", async () => {
      await page.evaluate(`got.length = 0; window.between = show("/page-frame.html", (frame) => (window.ready = true))`);
      await until(`window.ready`);
      // A page the agent wrote tells it where to go, and moves itself there: neither does anything.
      const blank = `<!doctype html><script>
        for (let i = 0; i < parent.frames.length; i++) parent.frames[i].postMessage({ type: "stolos:page", url: "${other.url}/told" }, "*");
        location.href = "${app}/page-frame.html";
      </` + "script>";
      write(p.folder, "site/tell.html", blank);
      const moved = page.waitForResponse(app + "/page-frame.html");
      await page.evaluate(`window.fourth = show("${p.base}site/tell.html")`);
      assert.equal((await moved).status(), 403);
      await page.waitForTimeout(500);
      assert.equal(other.hits(), 0, "a page the agent wrote reached another service");
      // The app's own word does.
      await page.evaluate(`between.contentWindow.postMessage({ type: "stolos:page", url: "${other.url}/asked" }, "${app}")`);
      for (let i = 0; i < 100 && !other.hits(); i++) await page.waitForTimeout(50);
      assert.equal(other.hits(), 1);
    });  } finally {
    await browser.close();
  }
});
