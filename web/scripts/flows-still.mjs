// Nothing moves under his pointer: helpers, runs in the list, and the card of a team stay where he saw them.
import assert from "node:assert/strict";
import { box, flow, go, panel, server } from "./flow-kit.mjs";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const nav = (page) => page.getByRole("navigation", { name: "Projects and runs" });
/** Where every run row stands, by its id. */
const rows = (page) => nav(page).locator("li[data-id]").evaluateAll((els) => Object.fromEntries(els.map((el) => [el.dataset.id, Math.round(el.getBoundingClientRect().top)])));
const ids = async (page) => Object.entries(await rows(page)).sort((a, b) => a[1] - b[1]).map(([id]) => id);
const row = (page, id) => nav(page).locator('li[data-id="' + id + '"] button[aria-current], li[data-id="' + id + '"] > button').first();
const helper = (id, name, state, more = {}) => server.emit("helper", { id, name, role: "builder", task: "Do the " + name + " part", state, startedAt: Date.now() - 5000, steps: 1, ...more });

export async function still() {
  await flow("helpers stand in the order they set out, and a new request begins with its own", "big-job", async (page) => {
    await panel(page);
    const side = page.getByRole("complementary");
    await side.getByRole("tab", { name: /^Fleet/ }).click();
    const names = () => side.getByRole("region", { name: "Crew" }).locator(".card button[aria-expanded] span.font-medium").allInnerTexts();
    await page.getByText("Write the CSV export").first().waitFor();
    assert.deepEqual(await names(), ["Mara", "Theo", "Iris"]);
    helper("h1", "Mara", "done", { endedAt: Date.now() });
    await side.getByRole("img", { name: "Finished" }).nth(1).waitFor();
    assert.deepEqual(await names(), ["Mara", "Theo", "Iris"], "nobody changed places when one finished");
    // A new request: only its helpers. One from before is there again when he opens it from the chat.
    server.emit("turn.ended", { turnId: "t1", stopReason: "end_turn" });
    await wait(50);
    server.emit("user.message", { text: "Now the links" });
    server.emit("turn.started", { turnId: "t2" });
    helper("helper_Nils", "Nils", "working", { startedAt: Date.now() });
    await side.getByText("Nils", { exact: true }).waitFor();
    assert.deepEqual(await names(), ["Nils"]);
    helper("helper_Nils", "Nils", "done", { startedAt: Date.now(), endedAt: Date.now() });
    await wait(200);
    assert.deepEqual(await names(), ["Nils"]);
    const before = page.getByRole("region", { name: "Fleet", exact: true }).first();
    await before.getByRole("button", { name: /3 helpers/ }).click();
    await before.getByRole("button", { name: /Mara.*part/ }).click();
    await side.getByRole("button", { name: /Mara/, expanded: true }).waitFor();
    assert.deepEqual(await names(), ["Mara", "Nils"]);
  });

  await flow("rows keep their places while the mouse is over the list, and glide there when it leaves", "many-runs", async (page) => {
    await row(page, "s1").waitFor();
    await wait(400);
    const before = await ids(page);
    await row(page, before[1]).hover();
    const last = before[3];
    // Another run finishes and he gets a message from one further down: both would move up.
    server.emit("session.updated", { session: { id: last, projectId: "p1", updatedAt: Date.now() + 1000, status: "done", unseen: true } }, last);
    await wait(400);
    assert.deepEqual(await ids(page), before, "rows moved under the mouse");
    server.emit("session.created", { session: { id: "new1", projectId: "p1", title: "A run that is new", status: "running", createdAt: Date.now(), updatedAt: Date.now() + 2000, turns: 1, mode: "auto" } }, "new1");
    await row(page, "new1").waitFor({ timeout: 1000 });
    assert.deepEqual((await ids(page)).filter((id) => id !== "new1"), before, "the new one shows and the others keep their order");
    await page.mouse.move(900, 400);
    await wait(500);
    assert.deepEqual((await ids(page)).slice(0, 3), ["w1", "new1", last], "away, they stand where they belong");
  });

  await flow("a click on a run moves no row", "many-runs", async (page) => {
    await page.setViewportSize({ width: 1440, height: 620 });
    await row(page, "s1").waitFor();
    // Words he has not sent, in a run that will then be further down.
    await box(page).fill("half a thought");
    await wait(500);
    const order = await ids(page);
    const list = nav(page).locator(".run-scroll");
    // The first, one that waits for him, one further down, the one with his unsent words, and one at the very edge.
    const edge = await list.evaluate((el) => {
      const bottom = el.getBoundingClientRect().bottom;
      return [...el.querySelectorAll("li[data-id]")].find((li) => { const at = li.getBoundingClientRect(); return at.top < bottom - 10 && at.bottom > bottom - 30; })?.dataset.id ?? null;
    });
    assert.ok(edge, "a row stands at the lower edge");
    const moved = [];
    for (const id of [order[2], "w1", order[5], "s1", edge]) {
      const button = row(page, id);
      const at = await button.boundingBox();
      // Where he sees it: not scrolled there by the test.
      const view = await list.boundingBox();
      if (!at || at.y < view.y || at.y > view.y + view.height - 8) continue;
      const was = await rows(page);
      await page.mouse.move(at.x + 40, Math.min(at.y + at.height / 2, view.y + view.height - 4));
      await page.mouse.down();
      await page.mouse.up();
      await wait(700);
      const now = await rows(page);
      for (const key of Object.keys(was)) if (now[key] !== was[key]) moved.push(id + ": " + key + " " + was[key] + " > " + now[key]);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.deepEqual(moved.slice(0, 4), []);
  });

  await flow("the card of a team stays open when the last helper finishes, and folds with his next message", "big-job", async (page) => {
    const card = page.getByRole("region", { name: "Fleet", exact: true });
    const head = card.locator("> button");
    await head.waitFor();
    assert.equal(await head.getAttribute("aria-expanded"), "true");
    for (const [id, name] of [["h1", "Mara"], ["h3", "Iris"]]) helper(id, name, "done", { endedAt: Date.now() });
    await card.getByText("3 helpers finished").waitFor();
    await wait(400);
    assert.equal(await head.getAttribute("aria-expanded"), "true", "it folded by itself");
    server.emit("turn.ended", { turnId: "t1", stopReason: "end_turn" });
    await wait(300);
    assert.equal(await head.getAttribute("aria-expanded"), "true");
    await box(page).fill("Now the links");
    await box(page).press("Enter");
    await page.waitForFunction(() => document.querySelector('[aria-label="Fleet"] > button')?.getAttribute("aria-expanded") === "false");
    // Opened again later it is folded too.
    await go(page, "Why the PDF is cut off");
    await go(page, "Add CSV export to reports");
    await head.waitFor();
    assert.equal(await head.getAttribute("aria-expanded"), "false");
  });
}
