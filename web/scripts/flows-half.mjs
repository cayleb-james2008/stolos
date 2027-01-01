// A window that is half his screen or less: what makes room for the side, and how it comes back.
import assert from "node:assert/strict";
import { flow, panel } from "./flow-kit.mjs";
import { aside, button, fresh, quiet, settle, wide } from "./flows-side.mjs";

/** Where the chat stands: how far the view is from its end, the free room under the rows, and the row at its top. */
const stands = (page) => page.evaluate(() => {
  const view = document.querySelector('[aria-label="Conversation"]'), top = view.getBoundingClientRect().top;
  const rows = [...view.querySelectorAll("[data-row]")], first = rows.find((r) => r.getBoundingClientRect().bottom > top + 1);
  return { top: Math.round(view.scrollTop), left: Math.round(view.scrollHeight - view.clientHeight - view.scrollTop), free: view.lastElementChild.offsetHeight, last: Math.round(view.getBoundingClientRect().bottom - rows.at(-1).getBoundingClientRect().bottom), row: first?.dataset.id };
});

async function turned() {
  const sizes = [[900, 900], [1440, 900], [560, 900], [1440, 500], [1440, 1000], [700, 620], [1440, 900]];
  await flow("made narrower, wider, lower and higher the window keeps the newest words at its end, with nothing empty under them", "long-run", async (page) => {
    await page.locator("[data-row]").first().waitFor();
    await settle(page);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await settle(page);
      const now = await stands(page);
      assert.ok(now.left <= 1 && now.free === 0 && now.last >= 0 && now.last < 80, width + " by " + height + ": " + JSON.stringify(now));
    }
    // He reads further up, past where older rows come: the row he reads stays.
    await page.getByRole("region", { name: "Conversation" }).hover();
    for (let i = 0; i < 24; i++) {
      await page.mouse.wheel(0, -100);
      await page.waitForTimeout(25);
    }
    await settle(page);
    for (const [width, height] of sizes) {
      const { row } = await stands(page);
      await page.setViewportSize({ width, height });
      await settle(page);
      const now = await stands(page), off = await page.evaluate((id) => {
        const view = document.querySelector('[aria-label="Conversation"]');
        return Math.round([...view.querySelectorAll("[data-row]")].find((r) => r.dataset.id === id).getBoundingClientRect().top - view.getBoundingClientRect().top);
      }, row);
      // The browser itself holds it to a few rows, on a slow computer too. What lost it before was a screen and more.
      assert.ok(now.free === 0 && Math.abs(off) <= 300, width + " by " + height + " lost his place: " + row + " is " + off + " px from the top, " + JSON.stringify(now));
    }
  });
  await flow("a short chat is at its top again after the window was narrow for a moment", "fix-verified", async (page) => {
    await settle(page);
    for (const [width, height] of [[420, 400], ...sizes]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(60);
    }
    await settle(page);
    const now = await stands(page);
    assert.ok(now.free === 0 && now.left <= 1, JSON.stringify(now));
  });
}

async function gives() {
  await flow("in half a window the run list makes room for the side, comes back over the chat at its button, and is there again after", "fix-verified", async (page) => {
    await fresh(page, 1262);
    await panel(page);
    await settle(page);
    assert.equal(await page.locator(".column-left").count(), 1, "there is room for all three");
    const head = page.getByRole("button", { name: "Projects and runs" });
    for (const width of [1261, 1146, 960, 800]) {
      await page.setViewportSize({ width, height: 900 });
      await settle(page);
      assert.equal(await page.locator(".column-left").count(), 0, "the list squeezes the chat at " + width);
      const [chat, side] = [await wide(page.getByRole("main")), await wide(page.locator(".beside"))];
      assert.ok(chat >= 420 && side >= 360, width + ": chat " + chat + ", side " + side);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.equal(await page.getByRole("dialog", { name: "Side panel" }).count(), 0, "the side covers the chat at " + width);
      await head.click();
      const list = page.getByRole("dialog", { name: "Projects and runs" });
      await list.waitFor();
      await page.keyboard.press("Escape");
      await list.waitFor({ state: "hidden" });
    }
    // Another run, picked from there: the chat changes and the side stays.
    await head.click();
    await page.getByRole("dialog", { name: "Projects and runs" }).getByRole("button", { name: /^Why the PDF is cut off/ }).click();
    await page.getByRole("dialog", { name: "Projects and runs" }).waitFor({ state: "hidden" });
    await page.locator("main header").getByText("Why the PDF is cut off").waitFor();
    await aside(page).waitFor();
    // Closed, the side hands its room back to the list.
    await button(aside(page)).click();
    await page.locator(".column-left").waitFor();
    await aside(page).waitFor({ state: "hidden" });
    await panel(page);
    await page.setViewportSize({ width: 799, height: 900 });
    await settle(page);
    assert.equal(await page.locator(".beside").count(), 0, "no room for two");
  }, { expected: quiet });
}
export async function half() {
  await gives();
  await turned();
}
