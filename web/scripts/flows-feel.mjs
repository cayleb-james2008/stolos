// How it feels: what he does is answered at once, nothing jumps, and who asks for less movement gets none.
import assert from "node:assert/strict";
import { box, flow, server, steps } from "./flow-kit.mjs";

export async function feel() {
  await flow("his words stand in the chat before the server answers, and come back when they could not be sent", "fix-verified", async (page) => {
    let answer;
    await page.route("**/prompt", (route) => { answer = route; });
    await box(page).fill("And the monthly one?");
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("And the monthly one?").waitFor({ timeout: 400 });
    await page.getByText("Thinking", { exact: true }).first().waitFor({ timeout: 400 });
    assert.equal(await box(page).inputValue(), "");
    assert.ok(answer, "the request is under way");
    await box(page).fill("Use March");
    await answer.fulfill({ status: 409, json: { error: "The run is busy" } });
    await page.getByRole("alert").getByText("Could not send: The run is busy").waitFor();
    assert.equal(await box(page).inputValue(), "And the monthly one?\nUse March");
    assert.equal(await page.locator('[data-row="you"]').getByText("And the monthly one?").count(), 0);
    await page.getByRole("button", { name: "Dismiss" }).click();
    await page.getByRole("alert").waitFor({ state: "detached" });
  }, { expected: /409/ });

  await flow("Stop, Undo and Check now say at once that they were heard", "unchecked", async (page, calls) => {
    let answer;
    for (const what of ["cancel", "undo"]) await page.route("**/" + what, (route) => { answer = route; });
    await page.getByRole("button", { name: "Check now" }).click();
    await page.getByRole("button", { name: "Checking" }).waitFor({ timeout: 400 });
    await page.getByText("Checking: npm test").first().waitFor();
    await page.getByRole("heading", { name: "Done and checked" }).waitFor();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await page.getByRole("button", { name: /^Undo 2 files/ }).click();
    assert.ok(await page.getByRole("button", { name: "Undoing" }).isDisabled());
    await answer.continue();
    await page.getByText("Undone: 1 file put back").waitFor();
    assert.equal(await page.getByRole("button", { name: /^Undo/ }).count(), 0);
    await box(page).fill("Go on");
    await box(page).press("Enter");
    await page.getByRole("button", { name: "Stop" }).click();
    await page.getByText("Stopping", { exact: true }).first().waitFor({ timeout: 900 });
    await answer.continue();
    await page.getByRole("button", { name: "Send" }).waitFor();
    assert.equal(calls.filter(([p]) => p.endsWith("/undo")).length, 1);
  });

  await flow("nothing jumps: words that stream in, a row that opens and closes, another run", "fix-verified", async (page) => {
    const wide = await steps(page, "scrollTop", async () => {
      server.emit("user.message", { text: "Why was it wrong?" });
      server.emit("turn.started", { turnId: "t9" });
      for (const word of ("The week began on Sunday in one place and on Monday in the others. ".repeat(12)).split(" ")) {
        server.emit("message.delta", { role: "agent", messageId: "talk", text: word + " " });
        await page.waitForTimeout(12);
      }
      await page.waitForTimeout(500);
    });
    // One line is 25 px high. Frames that came late, as on a busy computer, may travel further.
    const jumps = wide.filter(([px, ms]) => Math.abs(px) >= 25 && ms < 34);
    assert.deepEqual(jumps, [], "the chat jumped");
    assert.ok(wide.filter(([px]) => px > 0).length > 20, "it glides in many small steps");
    assert.ok(!wide.some(([px]) => px < 0), "what he reads never moves down");
    server.emit("turn.ended", { turnId: "t9", stopReason: "end_turn" });

    const more = page.getByRole("button", { name: /^Show output of/ }).last();
    await more.click();
    await page.waitForTimeout(500);
    const less = page.getByRole("button", { name: /^Hide output of/ }).last();
    const before = await less.boundingBox();
    await less.click();
    await page.waitForTimeout(500);
    const after = await more.boundingBox();
    assert.ok(Math.abs(after.y - before.y) <= 1, "what he clicked stays under the pointer: " + before.y + " to " + after.y);

    const blank = await page.evaluate(() => new Promise((resolve) => {
      let empty = 0;
      const until = performance.now() + 900;
      const look = () => {
        if (!document.querySelector("[data-row], h2")) empty++;
        if (performance.now() < until) requestAnimationFrame(look);
        else resolve(empty);
      };
      look();
      const go = (title) => [...document.querySelectorAll("nav button")].find((b) => b.textContent.startsWith(title)).click();
      go("Why the PDF");
      setTimeout(() => go("Fix Sunday"), 300);
    }));
    assert.equal(blank, 0, "frames with nothing in them");
  });

  await flow("who asks for less movement gets none, and everything still works", "empty", async (page) => {
    const moving = async (after) => {
      await page.waitForTimeout(50);
      const names = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").map((a) => (a.animationName ?? a.transitionProperty ?? "script") + " on " + a.effect.target?.className));
      assert.deepEqual(names, [], "still moving after " + after);
    };
    await box(page).fill("Make the weekly report count Sunday as the last day");
    await box(page).press("Enter");
    await moving("the first message");
    server.emit("message.delta", { role: "agent", messageId: "a", text: "I look at the report. **It counts" });
    await page.getByText("I look at the report. **It counts").waitFor();
    server.emit("ask", { id: "q9", kind: "question", from: "main", title: "Which day?", options: [{ id: "mon", label: "Monday" }] });
    await page.getByRole("button", { name: "Monday" }).click();
    await page.getByText(/You answered/).waitFor();
    await moving("an answer");
    await page.getByRole("button", { name: "Show the side panel" }).click();
    await moving("the panel");
    await page.getByRole("button", { name: "Hide the side panel" }).click();
    await moving("the panel closed");
    await page.getByRole("button", { name: /^Mode:/ }).click();
    await moving("a menu");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByText("Dark", { exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
    await moving("settings and another look");
    await page.getByText("System", { exact: true }).click();
    await page.keyboard.press("Escape");
    await moving("the dialog closed");
  }, { still: true });
}
