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
  await flow("the choices of what it may do stand in the same place whether or not something runs", "fix-verified", async (page) => {
    const places = async () => {
      await page.getByRole("button", { name: /^Mode:/ }).click();
      const menu = page.getByRole("group", { name: /^Mode:/ });
      await menu.waitFor();
      await page.waitForTimeout(300);
      const at = [];
      for (const choice of await menu.getByRole("button").all()) at.push([(await choice.innerText()).split("\n")[0], Math.round((await choice.boundingBox()).y)]);
      const said = await menu.getByText("From your next message.").isVisible();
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
  await flow("a ring beside the model says how full its memory is, only once there are numbers, and a click sums up", "fix-verified", async (page, calls) => {
    const ring = page.getByRole("button", { name: /of its memory is full/ });
    await page.getByRole("button", { name: /^Model:/ }).waitFor();
    assert.equal(await ring.count(), 0);
    server.emit("usage", { used: 42_000, size: 100_000 });
    await ring.waitFor();
    const words = "42% of its memory is full. When it is full it sums up and goes on.";
    assert.equal(await ring.getAttribute("aria-label"), words);
    assert.equal(await ring.getAttribute("title"), words);
    assert.equal(await ring.getAttribute("data-tone"), "quiet");
    await ring.click();
    await page.waitForTimeout(200);
    assert.equal(calls.filter(([path]) => path.endsWith("/compact")).length, 1);
    server.emit("usage", { used: 85_000, size: 100_000 });
    await page.getByRole("button", { name: /^85%/ }).waitFor();
    assert.equal(await ring.getAttribute("data-tone"), "warn");
    // Numbers that are not numbers change nothing, and another run shows none of this one's.
    server.emit("usage", { used: null, size: null });
    await page.waitForTimeout(200);
    assert.equal(await ring.count(), 1);
    await go(page, "Why the PDF is cut off");
    await ring.waitFor({ state: "detached" });
  }, { expected: /EventSource|Failed to load resource/ });
}
export async function menus() {
  await modelMenu();
  await modeMenu();
  await memoryRing();
}
