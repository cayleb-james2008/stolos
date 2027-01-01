// The menus under the message box, and the ring that says how full the memory is.
import assert from "node:assert/strict";
import { box, flow, go, server } from "./flow-kit.mjs";

async function modelMenu() {
  const bound = async (loc) => { const b = await loc.boundingBox(); return { top: b.y, bottom: b.y + b.height, height: Math.round(b.height) }; };
  await flow("the model menu is as tall as what is in it, leaves the message clear, and opens at the first click", "fix-verified", async (page) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await box(page).fill("one\ntwo\nthree\nfour");
    const button = page.getByRole("button", { name: /^Model:/ });
    assert.equal(await button.getAttribute("title"), null, "a tooltip stands where the menu opens");
    await button.hover();
    await page.waitForTimeout(700);
    await button.click();
    const menu = page.getByRole("dialog", { name: "Choose a model" });
    await menu.waitFor();
    await page.waitForTimeout(300);
    const [all, typed] = [await bound(menu), await bound(page.locator(".composer"))];
    assert.ok(all.bottom <= typed.top + 1 || all.top >= typed.bottom - 1, "the menu covers the message: " + JSON.stringify([all, typed]));
    assert.ok(all.height <= 460);
    const spare = await menu.evaluate((el) => { const list = el.querySelector("#model-rows"); return list.clientHeight - [...list.children].reduce((sum, c) => sum + c.offsetHeight, 0); });
    assert.ok(spare <= 8, spare + " px of the list is empty");
    // Typing shortens the list, never the menu under his eyes.
    await page.keyboard.type("zzzz");
    assert.equal((await bound(menu)).height, all.height);
    return all.height + " px";
  });
}
async function modeMenu() {
  await flow("the permission menu stands clear of the message box, with no blank strip, and its choices stay put whether or not something runs", "fix-verified", async (page) => {
    const places = async () => {
      await page.getByRole("button", { name: /^Mode:/ }).click();
      const menu = page.getByRole("group", { name: /^Mode:/ });
      await menu.waitFor();
      await page.waitForTimeout(300);
      const at = [];
      for (const choice of await menu.getByRole("button").all()) at.push([(await choice.innerText()).split("\n")[0], Math.round((await choice.boundingBox()).y)]);
      const said = await menu.getByText("From your next message.").isVisible();
      const [all, typed, last] = [await menu.boundingBox(), await page.locator(".composer").boundingBox(), await menu.getByRole("button").last().boundingBox()];
      assert.ok(all.y + all.height <= typed.y + 1, "the menu covers the message box: it ends at " + (all.y + all.height) + ", the box begins at " + typed.y);
      assert.ok(all.y + all.height - (last.y + last.height) <= 8, "there is a blank strip under the last choice");
      if (said) assert.ok((await menu.getByText("From your next message.").boundingBox()).y < at[0][1], "the line that comes and goes is not at the top");
      await page.keyboard.press("Escape");
      return { at, said };
    };
    const idle = await places();
    await box(page).fill("Carry on");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Stop" }).waitFor();
    const working = await places();
    assert.deepEqual(idle.at.map(([name]) => name), ["Auto", "Ask first", "Whole computer"]);
    assert.deepEqual(working.at, idle.at);
    assert.deepEqual([idle.said, working.said], [false, true]);
  });
}
async function memoryRing() {
  await flow("Settings puts the cursor into no field, words he talks then go to the box behind, and no browser is asked to keep a key", "fix-verified", async (page) => {
    const dialog = page.getByRole("dialog", { name: "Settings" });
    const held = () => dialog.locator("input:not([type=radio]):not([type=checkbox]), textarea").evaluateAll((all) => all.map((f) => f.value));
    await page.getByRole("button", { name: "Settings" }).click();
    const key = dialog.getByRole("textbox", { name: "OpenCode Go key" });
    await key.waitFor();
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.activeElement.tagName), "DIALOG");
    const before = await held();
    await page.keyboard.type("open the side panel", { delay: 5 });
    await dialog.getByRole("button", { name: "Memory folder" }).click();
    await page.keyboard.type(" and save it", { delay: 5 });
    assert.deepEqual(await held(), before);
    assert.equal(await dialog.count(), 1, "it stays open");
    assert.equal(await page.locator("input[type=password]").count(), 0);
    assert.equal(await key.evaluate((el) => getComputedStyle(el).webkitTextSecurity), "disc");
    assert.equal(await key.getAttribute("autocomplete"), "off");
    await key.click();
    await page.keyboard.type("sk-123");
    assert.equal(await key.inputValue(), "sk-123");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Message");
    assert.equal(await page.getByRole("textbox", { name: "Message" }).inputValue(), "open the side panel and save it");
    await page.getByRole("textbox", { name: "Message" }).fill("");
  });
  await flow("a ring beside the model says how full its memory is, and a click only opens what it says there", "fix-verified", async (page, calls) => {
    const ring = page.getByRole("button", { name: /of its memory is full/ });
    const card = page.getByRole("group", { name: /of its memory is full/ });
    const sum = card.getByRole("button", { name: "Sum up this chat" });
    const summed = () => calls.filter(([path]) => path.endsWith("/compact")).length;
    const inBox = () => page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Message", null, { timeout: 1000 });
    await page.getByRole("button", { name: /^Model:/ }).waitFor();
    assert.equal(await ring.count(), 0);
    server.emit("usage", { used: 42_000, size: 100_000 });
    await ring.waitFor();
    const words = "42% of its memory is full. When it is full the chat is summed up and it goes on.";
    assert.equal(await ring.getAttribute("aria-label"), words);
    assert.equal(await ring.getAttribute("title"), words);
    assert.equal(await ring.locator("[data-tone]").getAttribute("data-tone"), "quiet");
    await ring.click();
    await card.getByText("42% full: 42,000 of 100,000 tokens").waitFor();
    await page.waitForTimeout(200);
    assert.equal(summed(), 0, "opening it sums nothing up");
    await page.mouse.click(700, 200);
    await card.waitFor({ state: "hidden" });
    await inBox();
    await ring.click();
    await sum.click();
    await card.waitFor({ state: "hidden" });
    await inBox();
    await page.waitForTimeout(200);
    assert.equal(summed(), 1);
    server.emit("turn.started", { turnId: "c1" });
    await ring.click();
    await card.getByText("It is working. It can sum up when it is done.").waitFor();
    assert.equal(await sum.isDisabled(), true);
    await page.keyboard.press("Escape");
    await inBox();
    server.emit("turn.ended", { turnId: "c1", stopReason: "end_turn" });
    server.emit("usage", { used: 85_000, size: 100_000 });
    await page.getByRole("button", { name: /^85%/ }).waitFor();
    assert.equal(await ring.locator("[data-tone]").getAttribute("data-tone"), "warn");
    // Numbers that are not numbers change nothing, and another run shows none of this one's.
    server.emit("usage", { used: null, size: null });
    await page.waitForTimeout(200);
    assert.equal(await ring.count(), 1);
    await go(page, "Why the PDF is cut off");
    await ring.waitFor({ state: "detached" });
  }, { expected: /EventSource|Failed to load resource/ });
}
/** The server answers after half a second: with yes, or with a refusal. */
const slow = (page, refuse) => page.route(/\/(model|config)$/, async (route) => {
  await new Promise((done) => setTimeout(done, 500));
  await (refuse ? route.fulfill({ status: 409, json: { error: "The run is busy" } }) : route.continue());
});
const label = (page, what) => page.getByRole("button", { name: new RegExp("^" + what + ":") }).getAttribute("aria-label");
/** A pick with the mouse leaves the menu open: it is opened only when it is not. */
const modelMenuOf = async (page) => {
  const menu = page.getByRole("dialog", { name: "Choose a model" });
  if (!(await menu.isVisible())) await page.getByRole("button", { name: /^Model:/ }).click();
  return menu;
};
const pickModel = async (page, name) => (await modelMenuOf(page)).getByRole("option", { name }).first().click();
const pickMode = async (page, name) => {
  await page.getByRole("button", { name: /^Mode:/ }).click();
  await page.getByRole("group", { name: /^Mode:/ }).getByRole("button", { name: new RegExp("^" + name) }).click();
};
const pickLevel = async (page, name) => {
  await (await modelMenuOf(page)).getByRole("radio", { name, exact: true }).click();
  await page.keyboard.press("Escape");
};

async function atOnce() {
  await flow("menus stand there in full in the first frame, and keep their short fade when they go", "fix-verified", async (page) => {
    await page.getByRole("button", { name: /^Mode:/ }).waitFor();
    await page.waitForTimeout(500);
    for (const what of ["Model:", "Mode:", "Options for"]) {
      const seen = await page.evaluate((what) => {
        const button = document.querySelector('button[aria-label^="' + what + '"]');
        const menu = document.getElementById(button.getAttribute("popovertarget") ?? button.id.replace("-trigger", ""));
        button.click();
        const first = [getComputedStyle(menu).opacity, getComputedStyle(menu).translate];
        menu.hidePopover();
        return { first, going: getComputedStyle(menu).display };
      }, what);
      assert.deepEqual(seen.first, ["1", "none"], what + " fades in");
      assert.notEqual(seen.going, "none", what + " is cut off when it goes");
    }
  });

  await flow("the model, the thinking level and the permission he picks show at once, and the last pick wins", "fix-verified", async (page, calls) => {
    await slow(page);
    await page.getByRole("button", { name: /^Model:/ }).waitFor();
    await pickModel(page, /GPT-6 Sol/);
    assert.match(await label(page, "Model"), /GPT-6 Sol/);
    await pickLevel(page, "Medium");
    assert.match(await label(page, "Model"), /thinking Medium/);
    await pickMode(page, "Ask first");
    assert.equal(await label(page, "Mode"), "Mode: Ask first");
    await pickMode(page, "Auto");
    assert.equal(await label(page, "Mode"), "Mode: Auto");
    // Each is told in the order he picked; what shows never goes back to an earlier one on the way.
    const seen = [];
    for (let i = 0; i < 30; i++) {
      seen.push(await label(page, "Mode"));
      await page.waitForTimeout(100);
    }
    assert.deepEqual([...new Set(seen)], ["Mode: Auto"]);
    assert.match(await label(page, "Model"), /GPT-6 Sol, thinking Medium/);
    assert.deepEqual(calls.filter(([p]) => p.endsWith("/config")).map(([, b]) => b.value), ["ask", "auto"]);
  });

  await flow("a pick the server refuses goes back, and it says why", "fix-verified", async (page) => {
    await page.getByRole("button", { name: /^Model:/ }).waitFor();
    const [model, mode] = [await label(page, "Model"), await label(page, "Mode")];
    await slow(page, true);
    await pickModel(page, /GPT-6 Sol/);
    assert.match(await label(page, "Model"), /GPT-6 Sol/);
    await page.getByRole("alert").getByText("Could not change the model: The run is busy").waitFor();
    assert.equal(await label(page, "Model"), model);
    await page.getByRole("button", { name: "Dismiss" }).click();
    await pickMode(page, "Ask first");
    assert.equal(await label(page, "Mode"), "Mode: Ask first");
    await page.getByRole("alert").getByText("Could not change that: The run is busy").waitFor();
    assert.equal(await label(page, "Mode"), mode);
  }, { expected: /409/ });
}
export async function menus() {
  await modelMenu();
  await modeMenu();
  await memoryRing();
  await atOnce();
}
