// The chat stays with the newest words, also when they arrive while it still glides to what he sent.
import assert from "node:assert/strict";
import { box, flow, server } from "./flow-kit.mjs";

const LONG = "so the list page feels crowded on a small screen and the buttons sit too close together, give them more room. ".repeat(8) + "that is the last of it.";
/** When the engine's first word comes, counted from his Enter: all over the time the chat takes to get there. */
const AFTER = [150, 190, 230, 270, 310, 350, 390, 430, 470, 510, 550, 600];

/** Whether the line stands in sight, above the message box. */
const inSight = (page, text) => page.evaluate((text) => {
  const row = [...document.querySelectorAll('[data-row="agent"] p')].find((p) => p.textContent.includes(text));
  if (!row) return "not on the page";
  const view = document.querySelector('[aria-label="Conversation"]').getBoundingClientRect();
  const line = row.getBoundingClientRect();
  const floor = Math.min(view.bottom, document.querySelector("textarea[aria-label=Message]").getBoundingClientRect().top);
  return line.bottom <= floor + 1 ? "" : Math.round(line.bottom - floor) + " px below";
}, text);

export async function following() {
  for (const rate of [1, 4]) {
    await flow("after a long message the answer is in sight, whenever it comes" + (rate > 1 ? ", on a slow computer too" : ""), "long-run", async (page) => {
      const slow = await page.context().newCDPSession(page);
      // The window of the person it was found by: a tall one, where the rows below the view stand in for their height.
      await page.setViewportSize({ width: 1700, height: 1390 });
      let round = 0;
      await page.route("**/prompt", async (route) => {
        const [n, turnId] = [round, "f" + rate + "-" + round];
        await route.fulfill({ json: { turnId } });
        setTimeout(async () => {
          server.emit("user.message", { text: LONG + " " + n });
          server.emit("turn.started", { turnId });
          // As a model writes it, a few lines at a time.
          const say = (text) => server.emit("message.delta", { role: "agent", messageId: turnId, text });
          for (let line = 1; line <= 8; line++) {
            say("Step " + line + " is done and checked.\n\nNothing else moved.\n\n");
            await new Promise((done) => setTimeout(done, 45));
          }
          say("The last line of answer " + rate + "." + n + ".");
          server.emit("turn.ended", { turnId, stopReason: "end_turn" });
        }, AFTER[n]);
      });
      await page.locator("[data-row]").first().waitFor();
      // It is left in the middle of work.
      server.emit("turn.ended", { stopReason: "end_turn" });
      await slow.send("Emulation.setCPUThrottlingRate", { rate });
      const hidden = [];
      for (round = 0; round < AFTER.length; round++) {
        await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached", timeout: 10_000 });
        await box(page).fill(LONG + " " + round);
        await box(page).press("Enter");
        await page.getByText("The last line of answer " + rate + "." + round + ".").waitFor({ timeout: 10_000, state: "attached" });
        await page.waitForTimeout(1000 * rate);
        const where = await inSight(page, "The last line of answer " + rate + "." + round + ".");
        if (where) hidden.push("after " + AFTER[round] + " ms: " + where);
      }
      await slow.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      assert.deepEqual(hidden, []);
    });
  }

  // Several hundred rows, most of them far above and only standing in for their height. The browser must not move
  // the view on its own there: that was taken for his hand, and the chat stayed behind.
  await flow("on a very long run the chat stays at the end, message after message", "long-run", async (page) => {
    const view = page.getByRole("region", { name: "Conversation" });
    let round = 0;
    await page.route("**/prompt", async (route) => {
      const turnId = "l" + round;
      const { text } = route.request().postDataJSON();
      await route.fulfill({ json: { turnId } });
      server.emit("user.message", { text });
      server.emit("turn.started", { turnId });
      for (let line = 1; line <= 4; line++) {
        server.emit("message.delta", { role: "agent", messageId: turnId, text: "Step " + line + " is done and checked.\n\nNothing else moved.\n\n" });
        await new Promise((done) => setTimeout(done, 45));
      }
      server.emit("turn.ended", { turnId, stopReason: "end_turn" });
    });
    await page.locator("[data-row]").first().waitFor();
    server.emit("turn.ended", { stopReason: "end_turn" });
    await page.waitForTimeout(700);
    const behind = [];
    for (round = 0; round < 14; round++) {
      await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
      await box(page).fill(round % 2 ? LONG : "And the next one " + round);
      await box(page).press("Enter");
      await page.waitForTimeout(1200);
      const px = await view.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
      if (px > 2) behind.push("round " + round + ": " + px + " px");
    }
    assert.deepEqual(behind, []);
  });
  await flow("reading further up on a very long run, his line stays put as rows above get their height and new ones arrive", "long-run", async (page) => {
    const view = page.getByRole("region", { name: "Conversation" });
    await page.locator("[data-row]").first().waitFor();
    server.emit("turn.started", { turnId: "o3" });
    await page.waitForTimeout(700);
    await view.hover();
    await page.mouse.wheel(0, -300);
    await page.getByRole("button", { name: "Go to the newest" }).waitFor();
    // A row in the middle of the view, and how far down it stands.
    const mark = () => view.evaluate((el) => {
      const mid = el.getBoundingClientRect().top + el.clientHeight / 2;
      window.__row = [...el.querySelectorAll("[data-row]")].find((r) => r.getBoundingClientRect().bottom > mid);
      return [window.__row.getBoundingClientRect().top, el.scrollTop];
    });
    const now = () => view.evaluate((el) => [window.__row.getBoundingClientRect().top, el.scrollTop]);
    const off = [];
    for (let i = 0; i < 15; i++) {
      await page.waitForTimeout(250);
      const [top, at] = await mark();
      await page.mouse.wheel(0, -200);
      await page.waitForTimeout(350);
      const [after] = await now();
      // It comes down by what he turned the wheel, whatever happened above it.
      if (at > 200 && Math.abs(after - top - 200) > 3) off.push("step " + i + ": " + Math.round(after - top) + " px for 200");
    }
    const [top] = await mark();
    for (let i = 0; i < 8; i++) {
      server.emit("message.delta", { role: "agent", messageId: "new" + i, text: "Another line arrives below.\n\n" });
      server.emit("tool.call", { tool: { toolCallId: "new" + i, kind: "read", status: "completed", rawInput: { path: "src/new" + i + ".ts" } } });
      await page.waitForTimeout(120);
    }
    const [later] = await now();
    if (Math.abs(later - top) > 3) off.push("as new rows arrived: " + Math.round(later - top) + " px");
    assert.deepEqual(off, []);
  });
  await flow("a long folded line he opens leaves him at its first line, also while words stream in", "fix-verified", async (page) => {
    const view = page.getByRole("region", { name: "Conversation" });
    server.emit("user.message", { text: "Look at them all" });
    server.emit("turn.started", { turnId: "o1" });
    for (let i = 1; i <= 60; i++) server.emit("tool.call", { tool: { toolCallId: "open" + i, kind: "read", status: "completed", rawInput: { path: "src/file" + i + ".ts" } } });
    const line = view.getByRole("button", { name: /read 60 files/i });
    await line.waitFor();
    await page.waitForTimeout(700);
    await line.click();
    await page.waitForTimeout(700);
    const top = async () => Math.round((await line.boundingBox()).y - (await view.boundingBox()).y);
    const before = await top();
    assert.ok(before >= 0 && before < 80, "its first line is " + before + " px down the view");
    for (let i = 0; i < 4; i++) {
      server.emit("message.delta", { role: "agent", messageId: "o", text: "Another line arrives below.\n\n" });
      await page.waitForTimeout(250);
    }
    assert.equal(await top(), before);
    await page.getByRole("button", { name: "Go to the newest" }).waitFor();
  });

  await flow("while he reads further up, new words do not pull him away", "long-run", async (page) => {
    const view = page.getByRole("region", { name: "Conversation" });
    await page.locator("[data-row]").first().waitFor();
    server.emit("turn.started", { turnId: "o2" });
    await view.hover();
    await page.mouse.wheel(0, -900);
    await page.getByRole("button", { name: "Go to the newest" }).waitFor();
    await page.waitForTimeout(400);
    const at = await view.evaluate((el) => el.scrollTop);
    for (let i = 0; i < 6; i++) {
      server.emit("message.delta", { role: "agent", messageId: "o", text: "Another line arrives below.\n\n" });
      await page.waitForTimeout(150);
    }
    assert.equal(await view.evaluate((el) => el.scrollTop), at);
  });
}
