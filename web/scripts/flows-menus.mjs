// The menus under the message box, and the ring that says how full the memory is.
import assert from "node:assert/strict";
import { box, flow } from "./flow-kit.mjs";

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
export async function menus() {
  await modelMenu();
}
