// Nothing is silent or misleading: a stopped helper, freeing memory, a helper's task and his words to it, and being
// told when a run is done while he is elsewhere.
import assert from "node:assert/strict";
import { box, flow, go, panel, sent, server } from "./flow-kit.mjs";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const nav = (page) => page.getByRole("navigation", { name: "Projects and runs" });
const fleet = async (page) => {
  await panel(page);
  const side = page.getByRole("complementary");
  await side.getByRole("tab", { name: /^Fleet/ }).click();
  return side;
};

export async function said() {
  await flow("a stopped helper has no box to tick", "big-job", async (page) => {
    const side = await fleet(page);
    server.emit("turn.ended", { turnId: "t1", stopReason: "cancelled" });
    const mark = side.getByRole("img", { name: "Was stopped" }).first();
    await mark.waitFor();
    assert.doesNotMatch(await mark.getAttribute("class"), /lucide-square\b/);
  });

  await flow("summing up a chat shows that it began and that it is done, in the row and in the chat", "fix-verified", async (page) => {
    const ask = async (title) => {
      await nav(page).getByRole("button", { name: "Options for " + title }).click();
      await page.getByRole("button", { name: "Sum up this chat" }).click();
    };
    // A run that is not open: its row says it.
    await ask("Why the PDF is cut off");
    const row = nav(page).locator("li[data-id]").filter({ hasText: "Why the PDF is cut off" });
    await row.getByText("Summing up").waitFor({ timeout: 600 });
    await row.getByText("Summed up").waitFor();
    // The open one: its chat says it.
    await ask("Fix Sunday in the weekly report");
    const chat = page.getByRole("region", { name: "Conversation" });
    await chat.getByText("Summing up the chat so it can go on.").waitFor({ timeout: 600 });
    await chat.getByText("Summed up. It goes on from here.").waitFor();
    assert.equal(await chat.getByText("Summing up the chat so it can go on.").count(), 0);
  });

  await flow("an opened helper says its task once", "big-job", async (page) => {
    const side = await fleet(page);
    const theo = side.getByRole("button", { name: /^Theo/ });
    await theo.click();
    await side.getByText("Two places list the formats").waitFor();
    assert.equal(await side.getByText("Find every place that lists export formats").count(), 1);
  });

  await flow("words to a helper stand with it, also to one that has finished", "big-job", async (page, calls) => {
    const side = await fleet(page);
    await side.getByRole("button", { name: /^Theo/ }).click();
    await side.getByRole("button", { name: "Message Theo" }).click();
    assert.equal(await box(page).inputValue(), "to Theo: ");
    await page.keyboard.type("also check the cart");
    await page.keyboard.press("Enter");
    await side.getByText("You: also check the cart").waitFor();
    assert.equal(sent(calls, "/steer").text, "to Theo: also check the cart");
  });

  await flow("Settings can stop Stolos telling him when a run finishes, and the window says when it is in front", "fix-verified", async (page, calls) => {
    const fronts = () => calls.filter(([p]) => p === "/api/front").map(([, body]) => body);
    await wait(500);
    assert.equal(fronts().at(-1)?.front, true, JSON.stringify(fronts()));
    await page.evaluate(() => {
      document.hasFocus = () => false;
      window.dispatchEvent(new Event("blur"));
    });
    await wait(300);
    assert.equal(fronts().at(-1).front, false);
    await page.getByRole("button", { name: "Settings" }).click();
    const tell = page.getByRole("switch", { name: /Tell me when a run finishes or asks/ });
    assert.equal(await tell.isChecked(), true);
    await tell.click();
    await wait(300);
    assert.deepEqual(sent(calls, "/api/settings"), { notify: false });
    assert.equal(await tell.isChecked(), false);
  });
}
