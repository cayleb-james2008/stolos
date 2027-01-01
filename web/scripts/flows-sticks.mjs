// What he does sticks: a side he closed, a list he pulls wider, a thinking level he picks.
import assert from "node:assert/strict";
import { box, flow, focused, go, panel, server } from "./flow-kit.mjs";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const width = async (locator) => Math.round((await locator.boundingBox()).width);
const forget = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => /^stolos\.(size\.|panel-)/.test(k)).forEach((k) => localStorage.removeItem(k)));

export async function sticks() {
  await flow("a side he closed in a run stays closed there until he opens it", "big-job", async (page) => {
    await forget(page);
    await page.reload();
    const side = page.getByRole("complementary");
    await side.waitFor();
    await page.getByRole("button", { name: "Hide the side panel" }).click();
    await side.waitFor({ state: "detached" });
    await go(page, "Why the PDF is cut off");
    await go(page, "Add CSV export to reports");
    await page.getByRole("region", { name: "Fleet", exact: true }).waitFor();
    await wait(400);
    assert.equal(await side.count(), 0, "it came back");
    // A new request with a team in the same run does not open it either.
    server.emit("turn.ended", { turnId: "t1", stopReason: "end_turn" });
    server.emit("user.message", { text: "Now the links" });
    server.emit("turn.started", { turnId: "t2" });
    server.emit("helper", { id: "helper_Nils", name: "Nils", role: "scout", task: "Read the links", state: "working", startedAt: Date.now(), steps: 0 });
    await page.getByText("1 helper at work").waitFor();
    await wait(400);
    assert.equal(await side.count(), 0);
    // Nor after the window is loaded again.
    await page.reload();
    await page.getByText("1 helper at work").waitFor();
    await wait(400);
    assert.equal(await side.count(), 0);
    await page.getByRole("button", { name: /Show the side panel/ }).click();
    await side.waitFor();
    await go(page, "Why the PDF is cut off");
    await go(page, "Add CSV export to reports");
    await side.waitFor();
    await forget(page);
  });

  await flow("the run list can be pulled wider while the side is at its widest", "fix-verified", async (page) => {
    const grown = [];
    for (const wide of [1701, 1440, 1280]) {
      await page.setViewportSize({ width: wide, height: 900 });
      await forget(page);
      await page.reload();
      await box(page).waitFor();
      await panel(page);
      await page.getByRole("separator", { name: "Resize the side panel" }).press("End");
      await wait(300);
      const list = page.locator(".column-left"), side = page.locator(".beside"), chat = page.locator("main");
      const before = { list: await width(list), side: await width(side), chat: await width(chat) };
      const edge = await page.getByRole("separator", { name: "Resize the run list" }).boundingBox();
      await page.mouse.move(edge.x + edge.width / 2, 400);
      await page.mouse.down();
      await page.mouse.move(edge.x + 600, 400, { steps: 8 });
      await page.mouse.up();
      await wait(100);
      const after = { list: await width(list), side: await width(side), chat: await width(chat) };
      // Everything the chat above 640 and the side above 360 had to give, up to the list's own most of 440.
      const room = Math.min(440 - before.list, before.chat - 640 + before.side - 360);
      assert.ok(Math.abs(after.list - before.list - room) <= 2, wide + ": the list grew " + (after.list - before.list) + " of " + room + " " + JSON.stringify({ before, after }));
      assert.ok(after.chat >= 640 && after.side >= 360, wide + " " + JSON.stringify(after));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), wide);
      grown.push(wide + ": list " + before.list + " to " + after.list + ", side " + before.side + " to " + after.side);
    }
    await forget(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    return grown.join("; ");
  });

  await flow("a thinking level picked with the mouse gives him the message box, and his next key closes the menu", "go-usage", async (page) => {
    const menu = page.getByRole("dialog", { name: "Choose a model" });
    const open = async () => {
      await page.getByRole("button", { name: /^Model:/ }).click();
      await menu.getByRole("radio").first().waitFor();
    };
    await open();
    // With the keyboard it stays, so that he can go on in it.
    await menu.getByRole("radio").first().press("Enter");
    await wait(300);
    assert.equal(await menu.isVisible(), true, "the keyboard closed it");
    await menu.getByRole("radio").nth(1).click();
    await wait(300);
    assert.equal(await menu.isVisible(), true, "the mouse closed it");
    assert.equal(await focused(page), "Message");
    await page.keyboard.type("and check it");
    await menu.waitFor({ state: "hidden" });
    assert.equal(await box(page).inputValue(), "and check it");
  });
}
