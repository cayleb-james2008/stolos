// What a day beside OpenCode still ran into: where his dictated words land, what each run remembers, what the marks and
// the words say, and what can be read at a glance.
import assert from "node:assert/strict";
import { box, flow, focused, go, panel, sent, server, tool } from "./flow-kit.mjs";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const nav = (page) => page.getByRole("navigation", { name: "Projects and runs" });
const sideOf = (page) => page.getByRole("complementary");
const tabOn = (page) => sideOf(page).getByRole("tab", { selected: true }).getAttribute("id");
const forget = (page) => page.evaluate(() => localStorage.clear());
const mark = (id, status, more = {}) => server.emit("session.updated", { session: { id, status, updatedAt: Date.now() - 60000, ...more } }, id);
const newRun = (page) => nav(page).getByRole("button", { name: "New run", exact: true }).click();
/** No word on the screen that only a programmer would use. */
const plain = async (part, where) => {
  const said = await part.evaluate((el) => [el.innerText, ...[...el.querySelectorAll("[aria-label],[title],[placeholder]")].flatMap((x) => [x.getAttribute("aria-label"), x.getAttribute("title"), x.getAttribute("placeholder")])].join("\n"));
  assert.doesNotMatch(said, /workspace|\bshell\b|context|compact|sandbox/i, where);
};
async function marks() {
  await flow("a folded project shows what is most urgent inside it: a question, then work, then what finished", "fix-verified", async (page) => {
    const project = nav(page).getByRole("region", { name: "invoice-desk" });
    await project.locator("li[data-id=o2]").waitFor();
    mark("o1", "done", { projectId: "p1", unseen: true });
    mark("o2", "running", { projectId: "p1" });
    await project.getByRole("button", { name: /^invoice-desk/ }).click();
    const head = project.locator(".row").first();
    await head.getByRole("img", { name: "Working" }).waitFor();
    assert.equal(await head.getByRole("img", { name: "Finished" }).count(), 0, "it says finished while one still works");
    mark("o2", "attention", { projectId: "p1" });
    await head.getByRole("img", { name: "Needs you" }).waitFor();
    assert.equal(await head.getByRole("img").count(), 1);
    mark("o2", "done", { projectId: "p1" });
    await head.getByRole("img", { name: "Finished" }).waitFor();
    await forget(page);
  });

  await flow("New run takes the empty one back to the top, marked now", "fix-verified", async (page) => {
    const project = nav(page).getByRole("region", { name: "invoice-desk" });
    mark("o2", "done", { projectId: "p1" });
    await newRun(page);
    const blank = project.locator("li[data-id]").first();
    await blank.getByRole("button", { name: /^New run/ }).waitFor();
    const id = await blank.getAttribute("data-id");
    await go(page, "Why the PDF is cut off");
    server.emit("session.updated", { session: { id, updatedAt: Date.now() - 125000 } }, id);
    await wait(200);
    await newRun(page);
    await project.locator('li[data-id="' + id + '"] [aria-current]').waitFor();
    await wait(300);
    assert.equal(await project.locator("li[data-id]").first().getAttribute("data-id"), id, "it is not at the top");
    assert.match(await project.locator("li[data-id]").first().innerText(), /\bnow\b/);
    await forget(page);
  });

  await flow("the run list is 300 px wide until he drags it, and the chat keeps its 640 px", "fix-verified", async (page) => {
    const width = (s) => page.locator(s).evaluate((el) => Math.round(el.getBoundingClientRect().width));
    assert.equal(await width(".column-left"), 300);
    await panel(page);
    for (const w of [1440, 1280]) {
      await page.setViewportSize({ width: w, height: 900 });
      await wait(600);
      assert.ok((await width("main")) >= 640 && (await width(".beside")) >= 360 && (await width(".column-left")) >= 256, w + ": " + [await width(".column-left"), await width("main"), await width(".beside")]);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), w);
    }
    assert.ok((await width("main")) === 640, "at 1280 the chat stays at 640");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("separator", { name: "Resize the run list" }).press("Home");
    await page.reload();
    await box(page).waitFor();
    assert.equal(await width(".column-left"), 200, "what he dragged it to is kept");
    await forget(page);
  });
}
async function cursor() {
  await flow("opening a tab on the right never takes the cursor; only a click into a field does", "fix-verified", async (page, calls) => {
    await panel(page);
    await box(page).click();
    for (const name of ["Terminal", "Files", "Preview", "Memory", "Terminal"]) {
      await sideOf(page).getByRole("tab", { name: new RegExp("^" + name) }).click();
      await wait(250);
      assert.equal(await focused(page), "Message", "a click on " + name);
    }
    await page.keyboard.type("look at it");
    await page.keyboard.press("Control+b");
    await page.keyboard.press("Control+`");
    await page.getByRole("textbox", { name: "Terminal command" }).waitFor();
    await wait(250);
    assert.equal(await focused(page), "Message", "the terminal's key");
    await page.keyboard.type(" again");
    assert.equal(await box(page).inputValue(), "look at it again");
    // The buttons of the terminal do not put his words into the command line either.
    await page.getByRole("button", { name: "Clear terminal" }).click();
    await page.keyboard.type(", please");
    assert.equal(await box(page).inputValue(), "look at it again, please");
    assert.equal(sent(calls, "terminal/input"), undefined);
    const command = page.getByRole("textbox", { name: "Terminal command" });
    await command.click();
    await page.keyboard.type("ls");
    assert.equal(await command.inputValue(), "ls", "a click into the field gives it the cursor");
    // On a narrow window the side lies over the chat. What he types at the terminal is a command, and stays there.
    await command.fill("");
    await box(page).fill("");
    await page.setViewportSize({ width: 700, height: 800 });
    await page.getByRole("button", { name: /Show the side panel/ }).click();
    const sheet = page.getByRole("dialog", { name: "Side panel" });
    await sheet.getByRole("tab", { name: /^Terminal/ }).click();
    await page.getByText("Ready", { exact: true }).waitFor();
    await page.keyboard.type("ls");
    assert.deepEqual([await sheet.isVisible(), await command.inputValue(), await box(page).inputValue()], [true, "ls", ""]);
    await command.fill("");
    // The other tabs make way, and his words are in the box.
    await sheet.getByRole("tab", { name: /^Memory/ }).click();
    await page.keyboard.type("run the tests");
    await sheet.waitFor({ state: "hidden" });
    assert.equal(await box(page).inputValue(), "run the tests");
    await page.keyboard.press("Enter");
    await wait(200);
    assert.equal(sent(calls, "/prompt").text, "run the tests");
    assert.equal(sent(calls, "terminal/input"), undefined, "nothing ran");
    await page.setViewportSize({ width: 1440, height: 900 });
    await forget(page);
  });

  await flow("words spoken while Settings is open are in the message box when he closes it", "fix-verified", async (page) => {
    await box(page).fill("Fix it ");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    await settings.waitFor();
    await page.keyboard.type("and check the header!");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Enter");
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", " Then the footer.");
      document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    // A click on a part of Settings, and he goes on talking.
    await settings.getByRole("button", { name: "Look", exact: true }).click();
    await page.keyboard.type(" Thanks.");
    const folder = settings.getByRole("textbox", { name: "Memory folder" });
    await folder.click();
    await folder.fill("");
    await page.keyboard.type("~/notes");
    assert.equal(await folder.inputValue(), "~/notes", "a field he clicked into takes his words");
    await page.keyboard.press("Escape");
    await settings.waitFor({ state: "hidden" });
    assert.equal(await box(page).inputValue(), "Fix it and check the header Then the footer. Thanks.");
    assert.equal(await focused(page), "Message");
    await forget(page);
  });

  await flow("a model or a level picked with the mouse leaves the menu open, and his next key lands in the box", "fix-verified", async (page, calls) => {
    const menu = page.getByRole("dialog", { name: "Choose a model" });
    await page.getByRole("button", { name: /^Model:/ }).click();
    await menu.getByRole("radio", { name: "Medium" }).click();
    await wait(300);
    assert.equal(await menu.isVisible(), true, "a level closed it");
    assert.equal(await focused(page), "Message");
    await menu.getByRole("option", { name: /GPT-6 Sol/ }).click();
    await wait(300);
    assert.equal(await menu.isVisible(), true, "a model closed it");
    assert.equal(await focused(page), "Message");
    assert.equal(calls.filter(([p]) => p.endsWith("/model")).at(-1)[1].model, "gpt-6-sol");
    await page.keyboard.type("now go");
    await menu.waitFor({ state: "hidden" });
    assert.equal(await box(page).inputValue(), "now go");
    // Open again, and Escape only closes it.
    await page.getByRole("button", { name: /^Model:/ }).click();
    await menu.getByRole("radio", { name: "High", exact: true }).click();
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    assert.equal(await box(page).inputValue(), "now go");
    await forget(page);
  });
}
async function tabs() {
  await flow("each run keeps its own tab, also when its first message goes out and after a reload", "fix-verified", async (page) => {
    await panel(page);
    assert.equal(await tabOn(page), "tab-fleet", "a run he never chose a tab in");
    await sideOf(page).getByRole("tab", { name: /^Terminal/ }).click();
    await go(page, "Why the PDF is cut off");
    await wait(300);
    assert.equal(await tabOn(page), "tab-fleet", "the terminal came along");
    await go(page, "Fix Sunday");
    await wait(300);
    assert.equal(await tabOn(page), "tab-terminal");
    await page.reload();
    await box(page).waitFor();
    await panel(page);
    assert.equal(await tabOn(page), "tab-terminal", "after a reload");
    // A new run: what he chooses in it stays when the first message goes out.
    await newRun(page);
    await wait(300);
    await sideOf(page).getByRole("tab", { name: /^Memory/ }).click();
    await box(page).fill("Write the summary");
    await box(page).press("Enter");
    await wait(600);
    assert.equal(await tabOn(page), "tab-memory");
    // Also when his words send it to another project's folder.
    await newRun(page);
    await wait(300);
    await sideOf(page).getByRole("tab", { name: /^Files/ }).click();
    await box(page).fill("In weather-board, fix the chart");
    await box(page).press("Enter");
    await nav(page).getByRole("region", { name: "weather-board" }).locator("[aria-current]").waitFor();
    await wait(600);
    assert.equal(await tabOn(page), "tab-files");
    await forget(page);
  });
}

async function glance() {
  await flow("how far the helpers are, and what each one reported, without opening any", "big-job", async (page) => {
    await panel(page);
    await sideOf(page).getByRole("tab", { name: /^Fleet/ }).click();
    const crew = sideOf(page).getByRole("region", { name: "Crew" });
    await crew.getByText("1 of 3 helpers done").waitFor();
    await crew.getByRole("img", { name: "1 of 3 helpers done" }).waitFor();
    const theo = crew.getByRole("button", { name: /^Theo/ });
    assert.match(await theo.innerText(), /Two places list the formats: src\/report\.ts and the settings page\./);
    assert.doesNotMatch(await theo.innerText(), /Find every place|Both read from/);
    server.emit("helper", { id: "h1", name: "Mara", role: "builder", task: "Write the CSV export", state: "done", report: "## What I did\n\n**CSV export** is written in `csv.ts`, with the header row, the date column in your format, every number with two places and a test for each of these cases. Nothing else changed.", startedAt: Date.now() - 40000, endedAt: Date.now() });
    await crew.getByText("2 of 3 helpers done").waitFor();
    const line = crew.getByRole("button", { name: /^Mara/ }).getByText("CSV export is written in csv.ts");
    await line.waitFor();
    const lines = await line.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    assert.equal(lines, 2, "its first sentence on up to two lines");
    await theo.click();
    await sideOf(page).getByText("Find every place that lists export formats").waitFor();
    await forget(page);
  });

  await flow("one helper has no count over it", "fix-verified", async (page) => {
    server.emit("turn.started", { turnId: "t9" });
    server.emit("helper", { id: "h9", name: "Mara", role: "builder", task: "Look", state: "working", startedAt: Date.now() });
    await panel(page);
    await sideOf(page).getByRole("tab", { name: /^Fleet/ }).click();
    await sideOf(page).getByRole("button", { name: /^Mara/ }).waitFor();
    assert.equal(await sideOf(page).getByText(/helpers? done/).count(), 0);
    await forget(page);
  });

  await flow("every link of Settings brings its own part to the top, and marks it", "fix-verified", async (page) => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Settings" });
    await settings.getByRole("switch").first().waitFor();
    await wait(400);
    const list = settings.getByRole("navigation", { name: "Parts of Settings" });
    await plain(settings, "Settings");
    for (const name of ["Notifications", "Models", "Connected tools", "Learning", "Memory folder", "Connected tools", "Look"]) {
      await list.getByRole("button", { name, exact: true }).click();
      await wait(150);
      const off = await settings.locator("section").filter({ has: page.getByRole("heading", { name, exact: true }) }).evaluate((el) => Math.round(el.getBoundingClientRect().top - el.parentElement.getBoundingClientRect().top));
      assert.ok(Math.abs(off) <= 2, name + " is " + off + " px from the top");
      assert.equal(await list.locator("[aria-current]").innerText(), name);
    }
  });

  await flow("the screens use his words: summing up, the terminal, the project's files", "go-usage", async (page) => {
    await nav(page).getByRole("button", { name: "Options for Fix Sunday in the weekly report" }).click();
    await page.getByRole("button", { name: "Sum up this chat" }).click();
    const chat = page.getByRole("region", { name: "Conversation" });
    await chat.getByText("Summing up the chat so it can go on.").waitFor();
    await chat.getByText("Summed up. It goes on from here.").waitFor();
    await box(page).fill("/compact");
    await page.getByText("Sum up this chat").waitFor();
    await box(page).fill("");
    server.emit("usage", { used: 42000, size: 100000 });
    await page.getByRole("button", { name: /of its memory is full/ }).click();
    await page.locator("#memory-menu").getByRole("button", { name: "Sum up this chat" }).waitFor();
    await plain(page.locator("#memory-menu"), "the ring's card");
    await page.keyboard.press("Escape");
    await tool(page, "Terminal");
    await page.getByText("It works only inside this project").waitFor();
    await page.getByText("Ready", { exact: true }).waitFor();
    await plain(sideOf(page), "Terminal");
    await tool(page, "Files");
    await page.getByText("This project's files, to look at").waitFor();
    await plain(sideOf(page), "Files");
    await forget(page);
  });

  await flow("where no terminal can open it says why, and in the home folder that it is like any other", "fix-verified", async (page) => {
    const body = 'event: cannot\ndata: {"why":"The terminal cannot start here: bubblewrap (bwrap) is not installed"}\n\n';
    await page.route("**/terminal/stream", (r) => r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body }));
    await tool(page, "Terminal");
    await sideOf(page).getByText("The terminal cannot start here: bubblewrap (bwrap) is not installed").waitFor();
    await page.unroute("**/terminal/stream");
    await page.addInitScript(() => {
      // One that stays open, as the real one does.
      window.EventSource = class extends EventTarget {
        constructor() { super(); setTimeout(() => this.dispatchEvent(new MessageEvent("ready", { data: '{"pid":1,"boxed":false}' })), 50); }
        close() {}
      };
    });
    await page.reload();
    await tool(page, "Terminal");
    await sideOf(page).getByText("It works in your home folder, like any terminal.").waitFor();
    await plain(sideOf(page), "Terminal");
  });
  await flow("a command that was stopped says so on its line", "fix-verified", async (page) => {
    await tool(page, "Terminal");
    const log = page.getByRole("log", { name: "Terminal output" });
    const field = page.getByRole("textbox", { name: "Terminal command" });
    await page.getByText("Ready", { exact: true }).waitFor();
    await field.fill("sleep 40");
    await field.press("Enter");
    await log.getByRole("button", { name: "Stop this command" }).waitFor();
    await field.press("Control+c");
    await log.getByText(/^\$ sleep 40\s*Stopped\s*$/).waitFor();
    await field.fill("echo fine");
    await field.press("Enter");
    await log.getByText("ran echo fine").waitFor();
    assert.equal(await log.getByText("Stopped").count(), 1, "one that ran to its end says nothing");
    await field.fill("sleep 41");
    await field.press("Enter");
    await log.getByRole("button", { name: "Stop this command" }).click();
    await log.getByText(/^\$ sleep 41\s*Stopped\s*$/).waitFor();
    await forget(page);
  });
}

export const last = async () => { for (const part of [marks, cursor, tabs, glance]) await part(); };
