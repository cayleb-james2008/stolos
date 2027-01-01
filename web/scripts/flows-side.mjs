// What he does with his hands beside the chat: the column edges, the tool drawer, the side panel and the menus.
import assert from "node:assert/strict";
import { box, flow, focused, go, panel, server } from "./flow-kit.mjs";

/** The cursor arrives with the next frame, after what was already there to draw. */
const cursorIn = (page, label) => page.waitForFunction((label) => document.activeElement?.getAttribute("aria-label") === label, label);
const handle = (page, name) => page.getByRole("separator", { name, exact: true });
const wide = async (part) => Math.round((await part.boundingBox()).width);
const widths = async (page) => ({
  list: await wide(page.locator(".column-left")),
  chat: await wide(page.getByRole("main")),
  drawer: await wide(page.locator(".column-drawer")),
  panel: await wide(page.locator(".beside")),
});
/** Drags from a point by `dx` and says what got selected on the way. */
async function pull(page, x, y, dx) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 12 });
  await page.mouse.up();
  return page.evaluate(() => String(getSelection()));
}
/** The edges he sees, and the handle that belongs to each. */
const EDGES = [
  ["Resize the run list", "main", "left"],
  ["Resize the drawer", ".column-drawer > section", "left"],
  ["Resize the side panel", ".column-drawer > section", "right"],
];

async function edges() {
  await flow("each edge can be grabbed 5 px to either side of the line he sees, shows it at once and selects nothing", "fix-verified", async (page) => {
    await page.setViewportSize({ width: 1700, height: 1000 });
    await panel(page);
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.waitForTimeout(400);
    for (const [name, part, side] of EDGES) {
      const at = await page.locator(part).boundingBox();
      const edge = side === "left" ? at.x : at.x + at.width;
      const grip = await handle(page, name).boundingBox();
      assert.ok(grip.width >= 12, name + " is " + grip.width + " px wide");
      assert.ok(grip.x <= edge - 5 && grip.x + grip.width >= edge + 5, name + " is not on the edge: " + grip.x + " to " + (grip.x + grip.width) + " for " + edge);
      for (const off of [-5, 5]) {
        const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute("aria-label"), [edge + off, 500]);
        assert.equal(hit, name, name + " is not under the pointer " + off + " px from the edge");
      }
      await page.mouse.move(edge - 3, 500);
      const line = await handle(page, name).evaluate((el) => getComputedStyle(el, "::after").backgroundColor);
      assert.notEqual(line, "rgba(0, 0, 0, 0)", name + " shows no line under the pointer");
      for (const off of [-5, 5]) assert.equal(await pull(page, edge + off, 300, 40), "", name + " selected text");
      await handle(page, name).dblclick();
    }
    // The chat's scrollbar stays clear of the strip beside it.
    const chat = await page.getByRole("region", { name: "Conversation" }).boundingBox();
    const sheet = await page.getByRole("main").boundingBox();
    assert.ok(sheet.x + sheet.width - (chat.x + chat.width) >= 6, "the strip lies on the chat's scrollbar");
  }, { expected: /EventSource|Failed to load resource/ });
}

async function room() {
  await flow("with the Fleet panel open the drawer's edge takes room from the chat, then from the panel, and keeps it", "fix-verified", async (page) => {
    await page.setViewportSize({ width: 1700, height: 1000 });
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await box(page).waitFor();
    await panel(page);
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.waitForTimeout(400);
    const start = await widths(page);
    const grab = async (name, dx) => {
      const grip = await handle(page, name).boundingBox();
      assert.equal(await pull(page, grip.x + grip.width / 2, 500, dx), "", "dragging selected text");
      return widths(page);
    };
    // A little: only the chat gives.
    let now = await grab("Resize the drawer", -100);
    assert.equal(now.drawer, start.drawer + 100, JSON.stringify([start, now]));
    assert.equal(now.panel, start.panel);
    assert.equal(now.chat, start.chat - 100);
    // All the way: the chat stops at 420, the panel at its least, and the drawer is past 40% of the window.
    now = await grab("Resize the drawer", -900);
    assert.ok(Math.abs(now.chat - 420) <= 1, "the chat is " + now.chat);
    assert.ok(Math.abs(now.panel - 300) <= 1, "the panel is " + now.panel);
    assert.ok(now.drawer >= 700, "the drawer is " + now.drawer);
    await page.reload();
    await box(page).waitFor();
    await panel(page);
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.waitForTimeout(400);
    const after = await widths(page);
    for (const part of Object.keys(now)) assert.ok(Math.abs(after[part] - now[part]) <= 1, part + " was not kept: " + JSON.stringify([now, after]));
    // Back the other way, the chat gets its room again.
    now = await grab("Resize the drawer", 500);
    assert.ok(now.chat >= 700, "the chat is " + now.chat);
    // The panel takes from the chat first, then from the drawer.
    await handle(page, "Resize the side panel").dblclick();
    await handle(page, "Resize the drawer").focus();
    await page.keyboard.press("End");
    now = await grab("Resize the side panel", -300);
    assert.ok(Math.abs(now.chat - 420) <= 1 && now.panel > 550 && now.drawer >= 320, JSON.stringify(now));
    // The run list does the same.
    now = await grab("Resize the run list", 150);
    assert.ok(Math.abs(now.chat - 420) <= 1 && now.list > 300 && now.drawer >= 320 && now.panel >= 300, JSON.stringify(now));
    // A smaller window never pushes anything off the screen.
    for (const width of [1600, 1500]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.ok((await wide(page.getByRole("main"))) >= 419);
    }
    await page.evaluate(() => localStorage.clear());
    return "drawer " + after.drawer + " of 1700 px";
  }, { expected: /EventSource|Failed to load resource/ });
}

async function terminal() {
  await flow("the terminal opens with the cursor in its field, shows plain colours, and keeps each run its own output", "fix-verified", async (page) => {
    await page.route("**/terminal/stream", (r) => {
      const run = r.request().url().split("/sessions/")[1].split("/")[0];
      const said = run === "s1" ? "\u001b[32mgreen words\u001b[0m\n" + "a long line that goes on ".repeat(12) + "\nname    size\n" : "the other run\n";
      const frame = (event, data) => "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n";
      return r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: frame("ready", { pid: run === "s1" ? 41 : 42 }) + frame("output", { stream: "stdout", data: said, n: 1 }) + frame("exit", { code: 0 }) });
    });
    await page.getByRole("button", { name: "Terminal", exact: true }).click();
    const log = page.getByRole("log", { name: "Terminal output" });
    const field = page.getByRole("textbox", { name: "Terminal command" });
    await log.getByText("green words").waitFor();
    await cursorIn(page, "Terminal command");
    assert.ok(!(await log.innerText()).includes("[32m"), "a colour code is on the screen");
    const color = (el) => getComputedStyle(el).color;
    assert.notEqual(await log.getByText("green words").evaluate(color), await log.evaluate(color), "the green is not green");
    assert.ok(await log.evaluate((el) => el.scrollWidth <= el.clientWidth), "a long line does not wrap at the drawer's width");
    assert.ok((await log.innerText()).includes("name    size"), "the columns lost their shape");
    await field.fill("npm test");
    await go(page, "Why the PDF is cut off");
    await log.getByText("the other run").waitFor();
    assert.ok(!(await log.innerText()).includes("green words"), "the output of another run is on the screen");
    assert.equal(await field.inputValue(), "");
    assert.notEqual(await focused(page), "Terminal command", "another run took the cursor into the terminal");
    await go(page, "Fix Sunday in the weekly report");
    await log.getByText("green words").waitFor();
    assert.equal((await log.innerText()).split("green words").length, 2, "the output is there twice");
    assert.ok(!(await log.innerText()).includes("the other run"));
    assert.equal(await field.inputValue(), "npm test");
    // Away to another tab and back, it is all still there.
    await page.getByRole("tab", { name: "Git", exact: true }).click();
    await page.getByRole("tab", { name: "Terminal", exact: true }).click();
    await log.getByText("green words").waitFor();
    await cursorIn(page, "Terminal command");
  }, { expected: /EventSource|Failed to load resource/ });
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
    await page.getByRole("button", { name: "Terminal", exact: true }).click();
    const log = page.getByRole("log", { name: "Terminal output" });
    await log.getByText("Stopped to make room for a newer one.").waitFor();
    await page.getByRole("button", { name: "Restart terminal" }).click();
    await log.getByText(/Stopped to make room for a newer one\. A new shell started here\./).waitFor();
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
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const drawer = page.getByRole("region", { name: "Preview drawer" });
    const field = drawer.getByRole("textbox", { name: "Address of a page" });
    await drawer.getByRole("button", { name: "Show index.html" }).waitFor();
    assert.equal(await field.inputValue(), "", "an internal address is in the field");
    assert.equal(await field.getAttribute("placeholder"), "Address of a page");
    await cursorIn(page, "Address of a page");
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
    await drawer.getByRole("button", { name: "Show index.html" }).waitFor();
    assert.equal(await drawer.locator("iframe").count(), 0);
    assert.equal(await field.inputValue(), "");
  }, { expected: /EventSource|Failed to load resource/ });
}
async function git() {
  await flow("Git is the branch, the changed files and what each request changed: nothing about copies of the project", "fix-verified", async (page) => {
    // A run from before every run worked in the project folder still has these in its history.
    server.emit("worktree.ready", { path: "/home/you/Work/scratch/wt-1", branch: "stolos/old-copy", baseRef: "main" });
    await page.route("**/git/status", (r) => r.fulfill({ json: { isRepo: true, branch: "main", ahead: 0, behind: 0, files: [{ path: "src/dates.ts", code: " M", status: "modified", staged: false, masked: false }, { path: ".env", code: "??", status: "untracked", staged: false, masked: true }] } }));
    await page.route("**/git/diff*", (r) => r.fulfill({ json: { path: "src/dates.ts", additions: 1, deletions: 1, truncated: false, changed: true, lines: [{ t: "hunk", text: "@@ -1 +1 @@" }, { t: "del", text: "const day = 0;" }, { t: "add", text: "const day = 1;" }] } }));
    await page.getByRole("button", { name: "Git", exact: true }).click();
    const drawer = page.getByRole("region", { name: "Git drawer" });
    await drawer.getByText("main", { exact: true }).waitFor();
    const row = drawer.getByRole("button", { name: /src\/dates\.ts/ });
    await row.click();
    await drawer.getByText("const day = 1;").waitFor();
    assert.equal(await row.getAttribute("aria-expanded"), "true");
    await row.click();
    await drawer.getByText("const day = 1;").waitFor({ state: "detached" });
    assert.equal(await drawer.getByRole("button", { name: /\.env/ }).count(), 0, "a hidden file cannot be opened");
    assert.equal(await drawer.getByRole("button", { name: /Merge|Discard/ }).count(), 0);
    const words = await drawer.innerText();
    for (const gone of ["Worktree", "Shared folder", "Working tree", "Checkpoint", "repository", "copy", "project folder"]) assert.ok(!words.includes(gone), gone);
    // Nor do the columns name a copy.
    await page.getByRole("button", { name: "Close drawer" }).click();
    await panel(page);
    for (const tab of ["Fleet", "Changes"]) {
      await page.getByRole("tab", { name: new RegExp("^" + tab) }).click();
      assert.equal(await page.getByText("stolos/old-copy").count(), 0, tab + " names a copy");
    }
  }, { expected: /EventSource|Failed to load resource/ });
}async function beside() {
  const aside = (page) => page.getByRole("complementary", { name: "Fleet, changes and memory" });
  /** Notes every time the panel is taken off the screen from now on. */
  const watch = (page) => page.evaluate(() => {
    window.__gone = 0;
    new MutationObserver(() => document.querySelector(".beside") || window.__gone++).observe(document.body, { childList: true, subtree: true });
  });
  const chosen = (page) => page.getByRole("tab", { selected: true }).innerText();
  const startNew = (page) => page.getByRole("navigation").getByRole("button", { name: "New run", exact: true }).first().click();
  for (const [how, fixture] of [["opened by hand", "fix-verified"], ["that came by itself", "big-job"]]) {
    await flow("a side panel " + how + " keeps the tab he chose, and stays through New run", fixture, async (page) => {
      await page.evaluate(() => localStorage.clear());
      await page.reload();
      await page.locator("textarea").waitFor();
      if (fixture === "fix-verified") await panel(page);
      await aside(page).waitFor();
      await page.getByRole("tab", { name: /Memory/ }).click();
      await watch(page);
      if (fixture === "fix-verified") {
        await go(page, "Why the PDF is cut off");
        await page.waitForTimeout(300);
        assert.match(await chosen(page), /Memory/);
      }
      await startNew(page);
      await page.waitForTimeout(400);
      assert.match(await chosen(page), /Memory/);
      await box(page).fill("Tidy the notes");
      await page.keyboard.press("Enter");
      await page.getByRole("region", { name: "Conversation" }).getByText("Tidy the notes").waitFor();
      assert.equal(await page.evaluate(() => window.__gone), 0, "the panel left the screen");
    }, { expected: /EventSource|Failed to load resource/ });
  }
}
export async function side() {
  await edges();
  await room();
  await terminal();
  await crowded();
  await preview();
  await git();
  await beside();
}