// A window that is half his screen or less: what makes room for the side, and how it comes back.
import assert from "node:assert/strict";
import { flow, panel } from "./flow-kit.mjs";
import { aside, button, fresh, quiet, settle, wide } from "./flows-side.mjs";

export async function half() {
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
