// What the side's tools do for him: the terminal, the preview (also from a link in the chat) and Git.
import assert from "node:assert/strict";
import http from "node:http";
import { flow, focused, go, sent, server, tool } from "./flow-kit.mjs";

/** The cursor arrives with the next frame, after what was already there to draw. */
const cursorIn = (page, label) => page.waitForFunction((label) => document.activeElement?.getAttribute("aria-label") === label, label);

async function terminal() {
  await flow("the terminal leaves the cursor in the message box, shows plain colours, and keeps each run its own output", "fix-verified", async (page) => {
    await page.route("**/terminal/stream", (r) => {
      const run = r.request().url().split("/sessions/")[1].split("/")[0];
      const said = run === "s1" ? "\u001b[32mgreen words\u001b[0m\n" + "a long line that goes on ".repeat(12) + "\nname    size\n" : "the other run\n";
      const frame = (event, data) => "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n";
      return r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: frame("ready", { pid: run === "s1" ? 41 : 42 }) + frame("output", { stream: "stdout", data: said, n: 1 }) + frame("exit", { code: 0 }) });
    });
    await tool(page, "Terminal");
    const log = page.getByRole("log", { name: "Terminal output" });
    const field = page.getByRole("textbox", { name: "Terminal command" });
    await log.getByText("green words").waitFor();
    await cursorIn(page, "Message");
    assert.ok(!(await log.innerText()).includes("[32m"), "a colour code is on the screen");
    const color = (el) => getComputedStyle(el).color;
    assert.notEqual(await log.getByText("green words").evaluate(color), await log.evaluate(color), "the green is not green");
    assert.ok(await log.evaluate((el) => el.scrollWidth <= el.clientWidth), "a long line does not wrap at the side's width");
    assert.ok((await log.innerText()).includes("name    size"), "the columns lost their shape");
    // A click into the black field is where he wants to type, and marking something in it is not.
    await log.getByText("green words").dblclick({ position: { x: 10, y: 8 } });
    assert.equal(await page.evaluate(() => getSelection().toString().trim()), "green");
    assert.notEqual(await focused(page), "Terminal command");
    await log.click({ position: { x: 40, y: (await log.boundingBox()).height - 12 } });
    await cursorIn(page, "Terminal command");
    await field.fill("npm test");
    await go(page, "Why the PDF is cut off");
    await page.getByRole("tab", { name: "Terminal", exact: true }).click();
    await log.getByText("the other run").waitFor();
    assert.ok(!(await log.innerText()).includes("green words"), "the output of another run is on the screen");
    assert.equal(await field.inputValue(), "");
    assert.notEqual(await focused(page), "Terminal command", "its tab took the cursor into the terminal");
    await go(page, "Fix Sunday in the weekly report");
    await log.getByText("green words").waitFor();
    assert.equal((await log.innerText()).split("green words").length, 2, "the output is there twice");
    assert.ok(!(await log.innerText()).includes("the other run"));
    assert.equal(await field.inputValue(), "npm test");
    // Away to another tab and back, it is all still there.
    await page.getByRole("tab", { name: /^Changes/ }).click();
    await page.getByRole("tab", { name: "Terminal", exact: true }).click();
    await log.getByText("green words").waitFor();
    await cursorIn(page, "Message");
  }, { expected: /EventSource|Failed to load resource/ });
}
async function running() {
  await flow("a command that runs says so with a clock, Ctrl+C ends it, and the next one says that it waits", "fix-verified", async (page, calls) => {
    await tool(page, "Terminal");
    const log = page.getByRole("log", { name: "Terminal output" });
    const field = page.getByRole("textbox", { name: "Terminal command" });
    const waiting = page.getByRole("list", { name: "Waiting commands" });
    await cursorIn(page, "Message");
    await page.getByText("Ready", { exact: true }).waitFor();
    await field.fill("sleep 30");
    await field.press("Enter");
    await log.getByRole("button", { name: "Stop this command" }).waitFor();
    await log.getByText("0:01").waitFor();
    await field.fill("echo after");
    await field.press("Enter");
    await waiting.getByText("Waits").waitFor();
    assert.ok(!(await log.innerText()).includes("echo after"), "it is not in the log before its turn");
    // With words marked in the field, Ctrl+C copies and ends nothing.
    await field.fill("keep this");
    await field.selectText();
    await field.press("Control+c");
    await page.waitForTimeout(200);
    assert.equal(calls.filter(([p]) => p.endsWith("terminal/interrupt")).length, 0);
    await field.fill("");
    await field.press("Control+c");
    await log.getByText("ran echo after").waitFor();
    assert.equal(await log.getByRole("button", { name: "Stop this command" }).count(), 0);
    assert.equal(await waiting.count(), 0);
    // The Stop beside it does the same, and a waiting line can answer the one that runs.
    await field.fill("sleep 31");
    await field.press("Enter");
    await field.fill("yes");
    await field.press("Enter");
    await waiting.getByRole("button", { name: "Answer with it" }).click();
    await log.getByText("answered with yes").waitFor();
    await log.getByRole("button", { name: "Stop this command" }).click();
    await log.getByRole("button", { name: "Stop this command" }).waitFor({ state: "detached" });
  });
}
async function crowded() {
  await flow("a shell that was stopped to make room for a newer one says so, looked at or not", "fix-verified", async (page) => {
    let connects = 0;
    await page.route("**/terminal/stream", (r) => {
      const frame = (event, data) => "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n";
      // First it goes while he looks at it; the next one finds that it went while he did not.
      const body = ++connects === 1 ? frame("ready", { pid: 41 }) + frame("exit", { code: null, stopped: true, room: true }) : frame("ready", { pid: 43, room: true }) + frame("exit", { code: 0 });
      return r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body });
    });
    await tool(page, "Terminal");
    const log = page.getByRole("log", { name: "Terminal output" });
    await log.getByText("Stopped to make room for a newer one.").waitFor();
    await page.getByRole("button", { name: "Restart terminal" }).click();
    await log.getByText(/Stopped to make room for a newer one\. A new terminal started here\./).waitFor();
  }, { expected: /EventSource|Failed to load resource/ });
}
async function preview() {
  await flow("the preview is never white and silent: it says that nothing answers, and offers the page by name", "fix-verified", async (page) => {
    let there = false;
    let asked = 0;
    let built = true;
    await page.route("**/open-port", (r) => {
      const { port } = r.request().postDataJSON();
      asked++;
      return r.fulfill({ json: there ? { port, framed: port === 3000 } : { port: null } });
    });
    await page.route("http://localhost:3000/**", (r) => r.fulfill({ contentType: "text/html", body: "<p>the page at 3000</p>" }));
    await page.route("**/preview/**", (r) => r.fulfill({ status: built ? 200 : 404, contentType: "text/html", body: built ? "<h1>Invoices</h1>" : "" }));
    await page.evaluate(() => { window.__opened = []; window.open = (url) => void window.__opened.push(url); });
    await tool(page, "Preview");
    const drawer = page.getByRole("tabpanel", { name: "Preview" });
    const field = drawer.getByRole("textbox", { name: "Address of a page" });
    await drawer.getByRole("button", { name: "Show index.html" }).waitFor();
    assert.equal(await field.inputValue(), "", "an internal address is in the field");
    assert.equal(await field.getAttribute("placeholder"), "Address of a page");
    // A click on the tab left the cursor for his next words; the address is a click away.
    await cursorIn(page, "Message");
    await field.click();
    await page.keyboard.type("localhost:3000");
    await page.keyboard.press("Enter");
    await drawer.getByText("Nothing answers at http://localhost:3000. Start it, then try again.").waitFor();
    assert.equal(await drawer.locator("iframe").count(), 0);
    await drawer.getByRole("button", { name: "Try again" }).click();
    await page.waitForTimeout(200);
    assert.equal(asked, 2);
    // It answers now, and stands in the drawer: another origin than Stolos, with what a dev page needs.
    there = true;
    await drawer.getByRole("button", { name: "Try again" }).click();
    const between = drawer.frameLocator('iframe[title="Live preview"]');
    await between.frameLocator("iframe").getByText("the page at 3000").waitFor();
    assert.equal(await between.locator("iframe").getAttribute("src"), "http://localhost:3000/");
    assert.equal(await between.locator("iframe").getAttribute("sandbox"), "allow-scripts allow-forms allow-same-origin allow-popups allow-modals allow-downloads");
    // A page that would not let itself be framed is said so, with a window of its own to open.
    await field.fill("localhost:3001");
    await page.keyboard.press("Enter");
    await drawer.getByText("http://localhost:3001 is running, but it cannot be shown inside Stolos.").waitFor();
    assert.equal(await drawer.locator("iframe").count(), 0);
    await drawer.getByRole("button", { name: "Open it in a window" }).click();
    assert.deepEqual(await page.evaluate(() => window.__opened), ["http://localhost:3001/"]);
    // Stolos itself is never put inside itself, by any name.
    const before = asked;
    for (const name of ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]) {
      await field.fill(name + ":" + new URL(page.url()).port);
      await page.keyboard.press("Enter");
      await drawer.getByRole("alert").getByText("That is Stolos itself.").waitFor();
      assert.equal(await drawer.locator("iframe").count(), 0);
    }
    assert.equal(asked, before);    await drawer.getByRole("button", { name: "Show index.html" }).click();
    await drawer.frameLocator("iframe").getByRole("heading", { name: "Invoices" }).waitFor();
    // Gone since: said, with a way to try again.
    built = false;
    await drawer.getByRole("button", { name: "Reload preview" }).click();
    await drawer.getByText("index.html is not there. Build it, then try again.").waitFor();
    assert.equal(await drawer.locator("iframe").count(), 0);
    built = true;
    await drawer.getByRole("button", { name: "Try again" }).click();
    await drawer.frameLocator("iframe").getByRole("heading", { name: "Invoices" }).waitFor();
    // Another run starts with nothing of this one.
    await go(page, "Why the PDF is cut off");
    await page.getByRole("tab", { name: /^Preview/ }).click();
    await drawer.getByRole("button", { name: "Show index.html" }).waitFor();
    assert.equal(await drawer.locator("iframe").count(), 0);
    assert.equal(await field.inputValue(), "");
  }, { expected: /EventSource|Failed to load resource/ });
}
async function git() {
  await flow("Changes holds Git: the last request, then each earlier one, then what Git has not saved, with long lists folded", "fix-verified", async (page) => {
    const many = Array.from({ length: 11 }, (_, i) => ({ path: "src/part" + i + ".ts", code: " M", status: "modified", staged: false, masked: false }));
    await page.route("**/git/status", (r) => r.fulfill({ json: { isRepo: true, branch: "totals", ahead: 2, behind: 0, files: [{ path: "src/dates.ts", code: " M", status: "modified", staged: false, masked: false }, { path: ".env", code: "??", status: "untracked", staged: false, masked: true }, ...many] } }));
    await page.route("**/git/diff*", (r) => r.fulfill({ json: { path: "src/dates.ts", additions: 1, deletions: 1, truncated: false, changed: true, lines: [{ t: "hunk", text: "@@ -1 +1 @@" }, { t: "del", text: "const day = 0;" }, { t: "add", text: "const day = 1;" }] } }));
    // A second request, so that the first one is an earlier one. A run from before every run worked in the project
    // folder still has a hidden copy in its history.
    server.emit("worktree.ready", { path: "/home/you/Work/scratch/wt-1", branch: "stolos/old-copy", baseRef: "main" });
    server.emit("user.message", { text: "Now the totals" });
    server.emit("turn.started", { turnId: "g2" });
    server.emit("turn.ended", { turnId: "g2", stopReason: "end_turn" });
    await tool(page, "Changes");
    const here = page.getByRole("tabpanel", { name: /^Changes/ });
    await here.getByRole("region", { name: "Not saved as a version yet" }).getByText("totals", { exact: true }).waitFor();
    await here.getByText("2 saved versions are not on GitHub yet").waitFor();
    await here.getByRole("region", { name: "Changes by request" }).getByRole("button", { name: /Sunday.*\d files?/i }).waitFor();
    assert.deepEqual(await here.getByRole("heading").allInnerTexts(), ["What each request changed", "Not saved as a version yet"]);
    const open = here.getByRole("region", { name: "Not saved as a version yet" });
    assert.equal(await open.getByRole("listitem").count(), 8);
    await open.getByRole("button", { name: "Show all 13 files" }).click();
    assert.equal(await open.getByRole("listitem").count(), 13);
    const row = open.getByRole("button", { name: /src\/dates\.ts/ });
    await row.click();
    await open.getByText("const day = 1;").waitFor();
    assert.equal(await row.getAttribute("aria-expanded"), "true");
    await row.click();
    await open.getByText("const day = 1;").waitFor({ state: "detached" });
    assert.equal(await open.getByRole("button", { name: /\.env/ }).count(), 0, "a hidden file cannot be opened");
    assert.equal(await page.getByRole("button", { name: /Merge|Discard/ }).count(), 0);
    const words = await page.getByRole("complementary").innerText();
    for (const gone of ["Worktree", "Shared folder", "Working tree", "Checkpoint", "old-copy"]) assert.ok(!words.includes(gone), gone);
    assert.equal(await page.getByRole("tab", { name: "Git", exact: true }).count(), 0, "Git has a tab of its own");
  }, { expected: /EventSource|Failed to load resource/ });
}
async function chatLink() {
  await flow("a local address he clicks opens beside the chat, and in a window of its own with Ctrl or the middle button", "fix-verified", async (page, calls) => {
    // A page on another port of this computer, as a dev server is.
    const site = http.createServer((q, r) => r.writeHead(200, { "content-type": "text/html" }).end("<h1>Dev page</h1>"));
    await new Promise((done) => site.listen(0, "127.0.0.1", done));
    const there = "http://localhost:" + site.address().port + "/index.html";
    try {
      await page.setViewportSize({ width: 1700, height: 1000 });
      await page.route("**/open-port", (r) => r.fulfill({ json: r.request().postDataJSON().port === 4000 ? { port: null } : { port: site.address().port, framed: true } }));
      server.emit("message.delta", { role: "agent", messageId: "live", text: "It runs at http://localhost:5199/index.html, and `http://localhost:4000` was the old one." });
      const link = page.getByRole("link", { name: "http://localhost:5199/index.html" });
      await link.click();
      const drawer = page.getByRole("tabpanel", { name: "Preview" });
      // The page stands in one of Stolos's own, which alone may frame it.
      const dev = drawer.frameLocator('iframe[title="Live preview"]').frameLocator("iframe").getByRole("heading", { name: "Dev page" });
      await dev.waitFor();
      assert.equal(await drawer.getByRole("textbox", { name: "Address of a page" }).inputValue(), "http://localhost:5199/index.html");
      assert.equal(await drawer.frameLocator('iframe[title="Live preview"]').locator("iframe").getAttribute("src"), there);
      assert.deepEqual(sent(calls, "/open-port"), { port: 5199, url: "http://localhost:5199/index.html" });
      assert.ok(await link.isVisible(), "the chat is gone");
      const asWindow = async (open) => {
        const [shown] = await Promise.all([page.context().waitForEvent("page"), open()]);
        await shown.waitForURL(there);
        await shown.close();
      };
      await asWindow(() => link.click({ modifiers: ["Control"] }));
      await asWindow(() => link.click({ button: "middle" }));
      await asWindow(() => drawer.getByRole("button", { name: "Open it in a window" }).click());
      // The artifacts tab gives way, and what it showed is back after a look at another tab.
      await drawer.getByRole("tab", { name: "Artifacts" }).click();
      await link.click();
      await dev.waitFor();
      await page.getByRole("tab", { name: /^Changes/ }).click();
      await page.getByRole("tab", { name: "Preview", exact: true }).click();
      await dev.waitFor();
      await page.getByRole("link", { name: "http://localhost:4000" }).click();
      await drawer.getByText("Nothing answers at http://localhost:4000. Start it, then try again.").waitFor();
      assert.equal(await drawer.locator("iframe").count(), 0);
    } finally {
      site.closeAllConnections();
      site.close();
    }
  });
}

export async function sideTools() {
  await chatLink();
  await terminal();
  await running();
  await crowded();
  await preview();
  await git();
}
