// One whole job through the real app: real server, sealed box, snapshots and core; only the engine is a
// stand-in (server/test/fixtures/fake-acp.mjs), so no model is called.
//   node web/scripts/e2e.mjs [folder for pictures of each step]
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chromium } from "playwright-core";

const REPO = path.resolve(import.meta.dirname, "../..");
const PICTURES = process.argv[2] ? path.resolve(process.argv[2]) : "";
// The system browser's own binary, not the wrapper that starts a daily browser with a debugging port.
// Without one of these, playwright-core uses the browser it downloaded (as on CI).
const EXECUTABLE = process.env.CHROMIUM ?? ["/usr/lib/chromium/chromium"].find((p) => fs.existsSync(p));

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-e2e-")));
const home = path.join(root, "home");
const project = path.join(home, "shop");
const file = (name) => fs.readFileSync(path.join(project, name), "utf8");
const put = (name, text) => fs.writeFileSync(path.join(project, name), text);
fs.mkdirSync(path.join(project, ".fake-fx", "home"), { recursive: true });
// The stand-in keeps its helpers' logs here; the server looks for them under HOME.
fs.symlinkSync(path.join(project, ".fake-fx", "home"), path.join(home, ".fx"));
put("package.json", JSON.stringify({ type: "module", scripts: { test: "node --test" } }));
put("value.js", 'export const value = "bad";\n');
put("value.test.js", 'import test from "node:test";\nimport assert from "node:assert";\nimport { value } from "./value.js";\ntest("value is good", () => assert.equal(value, "good"));\n');
put(".gitignore", ".fake-fx/\n");
put("index.html", "<h1>Shop</h1>");
// A page as a dev server serves one: it keeps things in localStorage and takes news over a websocket.
put("dev-server.js", `
import { createServer } from "node:http";
import { createHash } from "node:crypto";
const page = \`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Shop</title>
<h1>from the terminal</h1><button onclick="localStorage.n = +(localStorage.n || 0) + 1; count.textContent = localStorage.n">Add one</button>
<p>Added <b id="count"></b> times</p><p id="news">waiting</p>
<script>count.textContent = localStorage.n || 0; new WebSocket("ws://" + location.host).onmessage = (e) => (news.textContent = e.data);</script>\`;
const server = createServer((q, r) => r.writeHead(200, { "content-type": "text/html" }).end(page));
server.on("upgrade", (q, socket) => {
  const accept = createHash("sha1").update(q.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: " + accept + "\\r\\n\\r\\n");
  let n = 0;
  const tick = setInterval(() => { const text = Buffer.from("hot update " + ++n); socket.write(Buffer.concat([Buffer.from([129, text.length]), text])); }, 300);
  socket.on("close", () => clearInterval(tick));
  socket.on("error", () => {});
});
server.listen(Number(process.argv[2]), "127.0.0.1");
`);execFileSync("git", ["init", "-q"], { cwd: project });
// The box shows the engine only where a real fx would be installed.
const engine = path.join(home, ".local", "bin", "fx");
fs.mkdirSync(path.dirname(engine), { recursive: true });
fs.copyFileSync(path.join(REPO, "server/test/fixtures/fake-acp.mjs"), engine);
fs.writeFileSync(path.join(home, ".local", "bin", "package.json"), '{ "type": "module" }\n');
fs.chmodSync(engine, 0o755);
fs.mkdirSync(path.join(root, "vault"));
fs.mkdirSync(path.join(root, "skills", "ship-it"), { recursive: true });
fs.writeFileSync(path.join(root, "skills", "ship-it", "SKILL.md"), "---\nname: ship-it\ndescription: Send the build out. Then check it.\n---\n");
fs.mkdirSync(path.join(root, "commands"));
fs.writeFileSync(path.join(root, "commands", "next.md"), "---\ndescription: Suggest three next prompts.\n---\n\nSuggest three next prompts. $ARGUMENTS\n");
fs.writeFileSync(path.join(root, "commands", "ship-it.md"), "---\ndescription: A command that must lose to the skill.\n---\n\nNever sent.\n");

const port = await new Promise((done) => {
  const probe = net.createServer().listen(0, "127.0.0.1", () => {
    const { port: free } = probe.address();
    probe.close(() => done(free));
  });
});
const server = spawn(process.execPath, [path.join(REPO, "server/src/main.ts")], {
  env: {
    PATH: process.env.PATH,
    HOME: home,
    ...(process.env.STOLOS_CORE ? { STOLOS_CORE: process.env.STOLOS_CORE } : {}),
    FLEET_IDE_PORT: String(port),
    FLEET_IDE_DATA: path.join(root, "data"),
    FLEET_IDE_VAULT: path.join(root, "vault"),
    FLEET_IDE_SKILLS: path.join(root, "skills"),
    FLEET_IDE_COMMANDS: path.join(root, "commands"),
    FLEET_IDE_FX: engine,
    FLEET_IDE_IDLE_MS: "0",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
server.stderr.on("data", (c) => (log += c));
await new Promise((done, fail) => {
  server.stdout.on("data", (c) => (log += c).includes("listening on") && done());
  server.on("exit", () => fail(new Error("the server did not start:\n" + log)));
});

const context = await chromium.launchPersistentContext(path.join(root, "browser"), { executablePath: EXECUTABLE || undefined, viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
const page = context.pages()[0] ?? (await context.newPage());
page.setDefaultTimeout(45_000);
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(e.message));
// Which request a console error was about.
page.on("response", async (r) => r.status() >= 400 && errors.push(r.status() + " " + r.url() + " " + (await r.text().catch(() => ""))));

let shot = 0;
async function step(name, run) {
  const began = Date.now();
  await run();
  if (PICTURES) await page.screenshot({ path: path.join(PICTURES, String(++shot).padStart(2, "0") + "-" + name.replaceAll(" ", "-") + ".png") });
  console.log("ok   " + name + " (" + (Date.now() - began) + " ms)");
}

const box = () => page.getByRole("textbox", { name: "Message" });
const see = (text) => page.getByText(text).first().waitFor();
const JOB = {
  do: [
    { plan: [{ content: "Fix the value", status: "in_progress" }, { content: "Run the tests", status: "pending" }] },
    { say: "The value is wrong. Fixing it." },
    { write: ["value.js", 'export const value = "good";\n'] },
    { sh: "node --test" },
    { plan: [{ content: "Fix the value", status: "completed" }, { content: "Run the tests", status: "completed" }] },
    { door: ["run_outside", { command: "echo sent", why: "Send the new build out" }] },
    { say: " Fixed, and the build is sent." },
  ],
};

try {
  if (PICTURES) fs.mkdirSync(PICTURES, { recursive: true });
  await step("open a project", async () => {
    await page.goto("http://127.0.0.1:" + port + "/");
    await page.getByRole("button", { name: "Add a project" }).first().click();
    await page.getByRole("textbox", { name: "Folder path" }).fill(project);
    await page.getByRole("button", { name: "Open path" }).click();
    await box().waitFor();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Message", "the cursor is not in the message box");
  });
  await step("ask and watch it work", async () => {
    await box().fill("go " + JSON.stringify(JOB));
    await box().press("Enter");
    await see("The value is wrong. Fixing it.");
  });
  await step("answer what it asks", async () => {
    await page.getByRole("button", { name: "Yes, run it once" }).first().click();
    await see(/You said yes to/);
  });
  await step("result card with evidence", async () => {
    await page.getByRole("button", { name: /^View changes/ }).waitFor();
    await see(/1 test passed/);
    assert.equal(file("value.js"), 'export const value = "good";\n');
  });
  await step("open the changes", async () => {
    await page.getByRole("button", { name: /^View changes/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("value.js").first().waitFor();
    await dialog.getByText('export const value = "good";').waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  });
  await step("undo", async () => {
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await page.getByRole("button", { name: "Undo 1 file" }).click();
    await see(/Undone: 1 file put back/);
    assert.equal(file("value.js"), 'export const value = "bad";\n');
  });
  await step("reload and see the same", async () => {
    await page.reload();
    await see("The value is wrong. Fixing it.");
    await see(/You said yes to/);
    await see(/1 test passed/);
    await see(/Undone: 1 file put back/);
    await page.getByRole("tab", { name: /Memory/ }).click();
    await see("Loaded for this run");
    await page.getByRole("tab", { name: /Fleet/ }).click();
    await page.getByRole("region", { name: "Crew" }).getByText(/^Finished/).waitFor();
    if (await page.getByRole("region", { name: "Progress" }).count()) throw new Error("nothing is open any more, and the side still lists it");
  });
  await step("pick a skill with the slash list", async () => {
    await page.getByRole("button", { name: "New run" }).first().click();
    await see(/What should we do in/);
    await box().pressSequentially("/sh");
    const ship = page.getByRole("option", { name: /\/ship-it/ });
    await ship.waitFor();
    assert.match(await ship.innerText(), /Send the build out\./);
    assert.doesNotMatch(await ship.innerText(), /must lose/);
    await box().press("Enter");
    assert.equal(await box().inputValue(), "/ship-it ");
    await box().fill("/ne");
    await page.getByRole("option", { name: /\/next/ }).waitFor();
    await box().press("Enter");
    assert.equal(await box().inputValue(), "/next ");
    await box().fill("/comp");
    await page.getByRole("option", { name: /\/compact/ }).waitFor();
    await box().press("Escape");
    await page.getByRole("listbox").waitFor({ state: "hidden" });
    await box().fill("");
  });
  await step("find the run in the palette", async () => {
    await box().focus();
    await page.keyboard.press("Control+k");
    const find = page.getByRole("combobox");
    await find.fill("Fixing it");
    await page.getByRole("option", { name: /Fixing it\./ }).first().waitFor();
    await find.press("Escape");
    await find.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Message", "focus did not return");
    await page.keyboard.press("Control+k");
    await find.fill("Fixing it");
    await page.getByRole("option", { name: /Fixing it\./ }).first().waitFor();
    await find.press("Enter");
    await see(/Undone: 1 file put back/);
  });
  await step("a server it started outlives a look at another run", async () => {
    await page.getByRole("button", { name: "New run" }).first().click();
    await see(/What should we do in/);
    // The blank run from the step with the slash list is the new run, not a second one beside it.
    const { sessions } = await page.evaluate(() => fetch("/api/state").then((r) => r.json()));
    assert.equal(sessions.filter((s) => !s.turns).length, 1);
    const at = 20_000 + Math.floor(Math.random() * 10_000);
    const serve = "require('http').createServer((q, r) => r.end('the page itself')).listen(" + at + ", '127.0.0.1')";
    await box().fill("go " + JSON.stringify({ do: [{ sh: 'setsid node -e "' + serve + '" >/dev/null 2>&1 & sleep 1' }, { say: "It is up at http://localhost:" + at }] }));
    await box().press("Enter");
    const link = page.getByRole("link", { name: "http://localhost:" + at });
    await link.waitFor();
    await page.getByRole("button", { name: "Stop" }).waitFor({ state: "hidden" });
    await page.getByRole("button", { name: /^go \{"do":\[\{"plan"/i }).first().click();
    await see(/Undone: 1 file put back/);
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: /^go \{"do":\[\{"sh"/i }).first().click();
    await link.waitFor();
    execFileSync("pgrep", ["-f", "listen\\(" + at]);
    // A box can be reached from outside only with a newer passt, which brings pesto.
    if (!["/usr/bin/pesto", "/usr/local/bin/pesto"].some((p) => fs.existsSync(p))) return;
    await link.click();
    await page.frameLocator('iframe[title="Live preview"]').frameLocator("iframe").getByText("the page itself").waitFor();
  });
  await step("a server he starts in the terminal outlives a look elsewhere", async () => {
    const at = 30_000 + Math.floor(Math.random() * 10_000);
    const terminal = page.getByRole("log", { name: "Terminal output" });
    const command = page.getByRole("textbox", { name: "Terminal command" });
    // A line of its own, not the words inside the command he typed.
    const printed = (word) => page.waitForFunction((word) => new RegExp("^" + word, "m").test(document.querySelector('[role="log"][aria-label="Terminal output"]')?.innerText ?? ""), word);
    // Wide enough that the side stands beside the page, so that the list can be clicked while it is open.
    await page.setViewportSize({ width: 1700, height: 1000 });
    const show = page.getByRole("button", { name: /Show the side panel/ });
    if (await show.isVisible()) await show.click();
    await page.getByRole("tab", { name: "Terminal", exact: true }).click();
    await page.getByText("Ready", { exact: true }).waitFor();
    await command.fill("node dev-server.js " + at + " >/dev/null 2>&1 & (sleep 2; echo printed-while-away) & sleep 0.5; echo started-it");
    await command.press("Enter");
    await printed("started-it");
    await page.getByRole("tab", { name: "Preview", exact: true }).click();
    await page.getByRole("button", { name: /^go \{"do":\[\{"plan"/i }).first().click();
    await see(/Undone: 1 file put back/);
    await page.waitForTimeout(2500);
    await page.getByRole("button", { name: /^go \{"do":\[\{"sh"/i }).first().click();
    await page.getByRole("tab", { name: "Terminal", exact: true }).click();
    await printed("printed-while-away");
    const said = await terminal.innerText();
    assert.match(said, /\$ node dev-server/, "the command he typed is gone");
    assert.equal(said.match(/^started-it/gm).length, 1, "the output is there twice");
    assert.doesNotMatch(said, /A new shell started here/);
    if (["/usr/bin/pesto", "/usr/local/bin/pesto"].some((p) => fs.existsSync(p))) {
      await page.getByRole("tab", { name: "Preview", exact: true }).click();
      await page.getByRole("textbox", { name: "Address of a page" }).fill("localhost:" + at);
      await page.getByRole("button", { name: "Load" }).click();
      // It stands in the side, beside the chat, and works as it would in a window.
      const inside = page.frameLocator('iframe[title="Live preview"]').frameLocator("iframe");
      await inside.getByRole("heading", { name: "from the terminal" }).waitFor();
      await inside.getByRole("button", { name: "Add one" }).click();
      await inside.getByText("Added 1 times").waitFor();
      await inside.getByText(/hot update [2-9]/).waitFor();
      await page.getByRole("button", { name: "Reload preview" }).click();
      await inside.getByText("Added 1 times").waitFor();
      if (PICTURES) {
        await inside.getByText(/hot update/).waitFor();
        await page.screenshot({ path: path.join(PICTURES, "preview-wide.png") });
        await page.setViewportSize({ width: 390, height: 844 });
        // On a phone the side lies over the chat, and is opened there.
        await page.getByRole("button", { name: /Show the side panel/ }).click();
        await inside.getByText(/hot update/).waitFor();
        await page.screenshot({ path: path.join(PICTURES, "preview-phone.png") });
        await page.setViewportSize({ width: 1700, height: 1000 });
      }
      await page.getByRole("tab", { name: "Terminal", exact: true }).click();
    }
    await page.getByRole("button", { name: "Stop terminal" }).click();
    await page.getByText("Stopped", { exact: true }).waitFor();
  });  assert.deepEqual(errors, []);
  console.log("All steps passed.");
} catch (e) {
  process.exitCode = 1;
  console.error("FAIL " + e.message);
  console.error(errors.join("\n"));
  console.error(log.slice(-3000));
  await page.screenshot({ path: path.join(PICTURES || os.tmpdir(), "stolos-e2e-failed.png") }).catch(() => {});
} finally {
  await context.close();
  server.kill();
  await new Promise((done) => (server.exitCode === null && server.signalCode === null ? server.on("exit", done) : done()));
  fs.rmSync(root, { recursive: true, force: true });
}
