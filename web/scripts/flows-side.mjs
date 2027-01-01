// The one side beside the chat: where its button and tabs stand, what gives way to what, and where his words go.
import assert from "node:assert/strict";
import { box, flow, focused, go, panel, server, tool } from "./flow-kit.mjs";

const TABS = ["Fleet", "Changes", "Files", "Preview", "Terminal", "Memory"];
export const quiet = /EventSource|Failed to load resource/;
export const aside = (page) => page.getByRole("complementary", { name: "Side panel" });
const tab = (page, name) => aside(page).getByRole("tab", { name: new RegExp("^" + name) });
export const button = (within) => within.getByRole("button", { name: /(Show|Hide) the side panel/ });
const at = async (part) => Object.values(await part.boundingBox()).map(Math.round);
const places = (page) => Promise.all(TABS.map((name) => at(tab(page, name))));
const chosen = async (page) => (await aside(page).getByRole("tablist", { name: "Side panel" }).getByRole("tab", { selected: true }).innerText()).replace(/[\s\d]+$/, "");
export const wide = async (part) => Math.round((await part.boundingBox()).width);
const widths = async (page) => ({ list: await wide(page.locator(".column-left")), chat: await wide(page.getByRole("main")), side: (await page.locator(".beside").count()) ? await wide(page.locator(".beside")) : 0 });
export const settle = (page) => page.waitForTimeout(400);
export const fresh = async (page, width, height = 900) => {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await box(page).waitFor();
  await button(page).first().waitFor();
};
async function drag(page, name, by) {
  const grip = await page.getByRole("separator", { name, exact: true }).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, 500);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + by, 500, { steps: 12 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => String(getSelection())), "", "dragging selected text");
}

async function corner() {
  await flow("one button in the top right corner opens the side and, at the same place, closes it", "fix-verified", async (page) => {
    for (const width of [1700, 1350, 1146, 790, 400]) {
      await fresh(page, width);
      const shut = await at(button(page));
      assert.ok(shut[0] + shut[2] >= width - 24 && shut[1] < 40, width + ": not in the corner " + shut);
      const press = () => page.mouse.click(shut[0] + shut[2] / 2, shut[1] + shut[3] / 2);
      await press();
      await settle(page);
      assert.deepEqual(await at(button(aside(page))), shut, width + ": the button moved");
      if (width >= 800) assert.equal(await button(page).count(), 1, width + ": two buttons");
      await press();
      await aside(page).waitFor({ state: "hidden" });
    }
    // By keyboard the cursor goes with the button, so the same key opens and closes.
    await fresh(page, 1700);
    await button(page).focus();
    for (const next of ["Hide the side panel", "Show the side panel", "Hide the side panel"]) {
      await page.keyboard.press("Enter");
      await settle(page);
      assert.equal(await focused(page), next);
    }
  });
}

async function still() {
  await flow("the six tabs keep their places whatever is chosen or counted, and nothing in them is cut", "fix-verified", async (page) => {
    await fresh(page, 1700);
    await panel(page);
    await settle(page);
    const first = await places(page);
    // No count lies on its word, also where the side has given way.
    const uncovered = async (counted) => {
      assert.equal(await page.getByRole("tab", { name: counted }).filter({ hasText: /\d/ }).count(), 2, "not two counts");
      for (const width of [1350, 1480, 1700]) {
        await page.setViewportSize({ width, height: 900 });
        await settle(page);
        const row = await page.evaluate(() => {
          const tabs = [...document.querySelectorAll('[aria-label="Side panel"] [role="tab"]')];
          const words = tabs.map((tab) => tab.querySelector("span").getBoundingClientRect());
          // Icons: the words are there for a screen reader only.
          if (words[0].width < 2) return null;
          const covered = tabs.flatMap((tab, i) => {
            const b = tab.querySelector("span span")?.getBoundingClientRect();
            return b ? [i, i + 1].filter((n) => words[n] && words[n].right > b.left + 0.5 && words[n].left < b.right - 0.5).map((n) => tab.id + " on " + tabs[n].id) : [];
          });
          return { covered, gaps: words.slice(1).map((word, i) => Math.round(word.left - words[i].right)) };
        });
        if (!row) continue;
        assert.deepEqual(row.covered, [], "a count lies on a word at " + width);
        // A word with a count beside it gives way by 2 px.
        assert.ok(Math.max(...row.gaps) - Math.min(...row.gaps) <= 5, "the words stand unevenly at " + width + ": " + row.gaps);
      }
    };
    await uncovered(/Changes|Memory/);
    const fits = async (when) => {
      for (const name of TABS) assert.ok(await tab(page, name).evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), when + ": " + name + " is cut");
    };
    for (const name of TABS) {
      await tab(page, name).click();
      assert.deepEqual(await places(page), first, "choosing " + name + " moved a tab");
    }
    server.emit("user.message", { text: "Look at the rest too" });
    server.emit("turn.started", { turnId: "k1" });
    for (const name of ["Iris", "Mara"]) server.emit("helper", { id: "helper_" + name, name, role: "scout", task: "Look", state: "working", startedAt: Date.now(), steps: 0 });
    await tab(page, "Fleet").getByText("2").waitFor();
    assert.deepEqual(await places(page), first, "a count moved a tab");
    await fits("at 480 px");
    await uncovered(/Fleet|Memory|Changes/);
    assert.equal(await wide(page.locator(".beside")), 480);
    await go(page, "Why the PDF is cut off");
    await settle(page);
    assert.deepEqual(await places(page), first, "another run moved a tab");
    // Too narrow for six words: icons of one width, in the same order, each with its name as a tip.
    await page.setViewportSize({ width: 1280, height: 900 });
    await settle(page);
    const small = await places(page);
    assert.equal(new Set(small.map((p) => p[2])).size, 1, "not one width: " + small.map((p) => p[2]));
    assert.deepEqual(small.map((p) => p[0]), [...small.map((p) => p[0])].sort((a, b) => a - b));
    for (const name of TABS) assert.ok((await tab(page, name).getAttribute("title")).startsWith(name), name + " has no tip");
    await fits("narrow");
  }, { expected: quiet });
}

async function room() {
  await flow("the list he dragged keeps its width, the chat gives way to 640 px, then the side to 360 px, and the list pulled wider takes from both", "fix-verified", async (page) => {
    await fresh(page, 1700, 1000);
    const shut = await widths(page);
    await panel(page);
    await settle(page);
    assert.deepEqual(await widths(page), { list: shut.list, chat: shut.chat - 480 + 8, side: 480 });
    for (const [width, list, chat, side] of [[1350, 300, 640, 404], [1306, 300, 640, 360], [1280, 274, 640, 360], [1262, 256, 640, 360]]) {
      await page.setViewportSize({ width, height: 1000 });
      await settle(page);
      assert.deepEqual(await widths(page), { list, chat, side }, "at " + width);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    for (const name of ["Files", "Preview", "Terminal"]) {
      await tab(page, name).click();
      await settle(page);
      assert.equal((await widths(page)).list, 256, name + " squeezed the list");
    }
    await page.setViewportSize({ width: 1350, height: 1000 });
    await settle(page);
    // The chat is at its least: the side gives the list what it has above its own.
    await drag(page, "Resize the run list", 100);
    assert.deepEqual(await widths(page), { list: shut.list + 44, chat: 640, side: 360 });
    await page.getByRole("separator", { name: "Resize the run list" }).dblclick();
    await page.setViewportSize({ width: 1700, height: 1000 });
    await settle(page);
    await drag(page, "Resize the run list", 100);
    const listed = await widths(page);
    assert.deepEqual([listed.list, listed.side], [shut.list + 100, 480]);
    await drag(page, "Resize the side panel", -900);
    const pulled = await widths(page);
    assert.deepEqual([pulled.list, pulled.chat], [listed.list, 640]);
    await drag(page, "Resize the side panel", pulled.side - 520);
    await page.reload();
    await box(page).waitFor();
    await panel(page);
    await settle(page);
    assert.equal((await widths(page)).side, 520, "the side's width was not kept");
    await button(page).click();
    await aside(page).waitFor({ state: "detached" });
    assert.deepEqual(await widths(page), { list: listed.list, chat: 1700 - listed.list - 14, side: 0 });
    await page.evaluate(() => localStorage.clear());
  }, { expected: quiet });
}

async function escape() {
  await flow("Escape in the message box stops the work whatever is open; inside the side it goes to the box and closes nothing", "fix-verified", async (page, calls) => {
    const stops = () => calls.filter(([p]) => p.endsWith("/cancel")).length;
    await fresh(page, 1700);
    await panel(page);
    for (const [i, name] of ["Files", "Changes", "Terminal"].entries()) {
      await tab(page, name).click();
      server.emit("turn.started", { turnId: "e" + i });
      await page.getByRole("button", { name: "Stop", exact: true }).waitFor();
      await box(page).click();
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      assert.equal(stops(), i + 1, name + " took the Escape");
      assert.equal(await chosen(page), name === "Terminal" || name === "Files" || name === "Changes" ? name : "");
      server.emit("turn.ended", { stopReason: "cancelled" });
    }
    for (const name of ["Files", "Terminal", "Memory"]) {
      await tab(page, name).click();
      // The click itself sends the cursor on, one frame later.
      await page.waitForTimeout(60);
      await tab(page, name).focus();
      await page.keyboard.press("Escape");
      assert.equal(await focused(page), "Message", name + ": the cursor did not come back");
      assert.equal(await chosen(page), name);
    }
    // Only where the side lies over the chat does Escape close it.
    await fresh(page, 790);
    await button(page).click();
    await aside(page).waitFor();
    await page.keyboard.press("Escape");
    await aside(page).waitFor({ state: "hidden" });
  }, { expected: quiet });
}

async function words() {
  await flow("after a click on any tab, also Terminal, his next words go into the message box", "fix-verified", async (page) => {
    await fresh(page, 1700);
    await panel(page);
    for (const name of [...TABS, "Terminal", "Terminal", "Preview"]) {
      await tab(page, name).click();
      await page.waitForTimeout(150);
      assert.equal(await focused(page), "Message", name + " took the cursor");
    }
  }, { expected: quiet });
}

async function remembered() {
  await flow("a run left and opened again shows the tab he had", "fix-verified", async (page) => {
    await fresh(page, 1700);
    await panel(page);
    await tab(page, "Files").click();
    await go(page, "Why the PDF is cut off");
    await settle(page);
    await tab(page, "Changes").click();
    await go(page, "Fix Sunday in the weekly report");
    await settle(page);
    assert.equal(await chosen(page), "Files");
    await go(page, "Why the PDF is cut off");
    await settle(page);
    assert.equal(await chosen(page), "Changes");
  }, { expected: quiet });
}

async function unpicked() {
  await flow("a tab he never picked does not follow him: a run he never chose in shows Fleet", "fix-verified", async (page) => {
    await fresh(page, 1700);
    await panel(page);
    assert.equal(await chosen(page), "Fleet");
    await tab(page, "Memory").click();
    await go(page, "Why the PDF is cut off");
    await settle(page);
    assert.equal(await chosen(page), "Fleet");
    await go(page, "Fix Sunday in the weekly report");
    await settle(page);
    assert.equal(await chosen(page), "Memory");
    await page.getByRole("navigation").getByRole("button", { name: "New run", exact: true }).first().click();
    await settle(page);
    assert.equal(await chosen(page), "Fleet");
  }, { expected: quiet });
}

async function coordinator() {
  await flow("the line on how it stands brings up what was said last, and is no button before anything was", "fix-verified", async (page) => {
    await tool(page, "Fleet");
    const crew = aside(page).getByRole("region", { name: "Crew" }), view = page.getByRole("region", { name: "Conversation" });
    const line = crew.getByRole("button", { name: /Finished/ });
    await line.waitFor();
    await view.evaluate((el) => (el.scrollTop = 0));
    await line.click();
    await page.waitForFunction(() => {
      const row = [...document.querySelectorAll('[data-row="agent"]')].at(-1).getBoundingClientRect(), box = document.querySelector('[aria-label="Conversation"]').getBoundingClientRect();
      return row.top < box.bottom && row.bottom > box.top;
    });
    server.emit("user.message", { text: "Look at the rest too" });
    server.emit("turn.started", { turnId: "k1" });
    await crew.getByText("Working", { exact: true }).waitFor();
    assert.equal(await crew.getByRole("button", { name: /Working/ }).count(), 0, "it has said nothing yet: nothing to press");
    server.emit("helper", { id: "helper_Iris", name: "Iris", role: "scout", task: "Look", state: "working", startedAt: Date.now(), steps: 0 });
    await crew.getByRole("button", { name: /Iris/ }).waitFor();
  });
  await flow("while it works, Changes lists what its steps have changed so far, and a click brings the step up", "fix-verified", async (page) => {
    await tool(page, "Changes");
    server.emit("user.message", { text: "Now the page" });
    server.emit("turn.started", { turnId: "k2" });
    await aside(page).getByText("It has changed no files so far.").waitFor();
    server.emit("tool.call", { tool: { toolCallId: "so-far", kind: "edit", status: "completed", rawInput: { path: "site/index.html" }, diff: { path: "site/index.html", additions: 3, deletions: 1, lines: [{ t: "add", text: "<p>Hello</p>" }], truncated: false } } });
    const row = aside(page).getByRole("region", { name: "Changes", exact: true }).getByRole("button", { name: /index\.html/ });
    await row.waitFor();
    await aside(page).getByText("Changed so far").waitFor();
    server.emit("message.delta", { role: "agent", messageId: "long", text: "A long answer.\n\n".repeat(80) });
    await page.getByRole("region", { name: "Conversation" }).getByText("A long answer.").last().waitFor();
    await row.click();
    await page.waitForFunction(() => {
      const step = [...document.querySelectorAll('[data-row="work"]')].at(-1).getBoundingClientRect(), box = document.querySelector('[aria-label="Conversation"]').getBoundingClientRect();
      return step.top < box.bottom && step.bottom > box.top;
    });
  });
}

async function beside() {
  /** Notes every time the panel is taken off the screen from now on. */
  const watch = (page) => page.evaluate(() => {
    window.__gone = 0;
    new MutationObserver(() => document.querySelector(".beside") || window.__gone++).observe(document.body, { childList: true, subtree: true });
  });
  const startNew = (page) => page.getByRole("navigation").getByRole("button", { name: "New run", exact: true }).first().click();
  for (const [how, fixture] of [["opened by hand", "fix-verified"], ["that came by itself", "big-job"]]) {
    await flow("a side panel " + how + " keeps each run its own tab, and stays through New run", fixture, async (page) => {
      await page.evaluate(() => localStorage.clear());
      await page.reload().then(() => page.locator("textarea").waitFor());
      if (fixture === "fix-verified") await panel(page);
      await aside(page).waitFor().then(() => tab(page, "Memory").click());
      await watch(page);
      if (fixture === "fix-verified") {
        await go(page, "Why the PDF is cut off");
        await page.waitForTimeout(300);
        assert.equal(await chosen(page), "Fleet");
      }
      await startNew(page);
      await page.waitForTimeout(400);
      assert.equal(await chosen(page), "Fleet"); // a run he never chose in
      await tab(page, "Memory").click();
      await box(page).fill("Tidy the notes");
      await page.keyboard.press("Enter");
      await page.getByRole("region", { name: "Conversation" }).getByText("Tidy the notes").waitFor();
      assert.equal(await chosen(page), "Memory", "the first message moved the tab");
      assert.equal(await page.evaluate(() => window.__gone), 0, "the panel left the screen");
    }, { expected: quiet });
  }
}

export async function side() {
  await corner();
  await still();
  await room();
  await escape();
  await words();
  await remembered();
  await unpicked();
  await coordinator();
  await beside();
}