// What happens to a message of his on its way: it is on the screen at once, never lost, never there twice.
import assert from "node:assert/strict";
import { box, flow, go, sent, server } from "./flow-kit.mjs";

export async function sending() {
  await flow("a letter he types redraws the message box, never the chat above it", "long-run", async (page) => {
    // React hands an element new props each time the part around it is drawn again.
    const drawn = () => page.evaluate(() => {
      const chat = document.querySelector("[data-chat]");
      const props = chat[Object.keys(chat).find((k) => k.startsWith("__reactProps$"))];
      return (window.__chat ??= props) === props;
    });
    const words = "The words of a long message come in faster than anyone types. ".repeat(6);
    // What was still loading when the box appeared has arrived: only his letters are left to redraw anything.
    await page.waitForTimeout(500);
    assert.equal(await drawn(), true);
    await box(page).pressSequentially(words);
    assert.equal(await box(page).inputValue(), words);
    assert.equal(await drawn(), true, "the chat was drawn again while he typed");
  });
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

  await flow("a message on its way stays with its own run, whatever he looks at meanwhile", "big-job", async (page) => {
    let answer;
    await page.route("**/o1/prompt", (route) => { answer = route; });
    const mine = page.locator('[data-row="you"]').getByText("Is it done?");
    await go(page, "Why the PDF is cut off");
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    await box(page).fill("Is it done?");
    await box(page).press("Enter");
    await mine.waitFor({ timeout: 400 });
    await go(page, "Add CSV export to reports");
    await page.locator('[data-row="you"]').getByText("CSV").first().waitFor();
    await page.getByRole("button", { name: "Stop" }).waitFor();
    assert.equal(await mine.count(), 0);
    await go(page, "Why the PDF is cut off");
    await mine.waitFor();
    await page.getByRole("button", { name: "Stop" }).waitFor();
    await go(page, "Add CSV export to reports");
    await page.locator('[data-row="you"]').getByText("CSV").first().waitFor();
    await answer.fulfill({ status: 409, json: { error: "The run is busy" } });
    await page.getByRole("alert").getByText("Could not send").waitFor();
    assert.equal(await page.getByRole("button", { name: "Stop" }).count(), 1, "this run still works");
    await go(page, "Why the PDF is cut off");
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    assert.equal(await box(page).inputValue(), "Is it done?");
    assert.equal(await mine.count(), 0);
  }, { expected: /409/ });

  await flow("the server has his message although its answer got lost: it is not in the box a second time", "fix-verified", async (page) => {
    // Asked again under the same name, the server says what it said the first time.
    for (const [words, noted] of [["And the monthly one?", true], ["And the yearly one?", false]]) {
      const names = [];
      let told;
      const over = new Promise((resolve) => { told = resolve; });
      const begin = () => (server.emit("user.message", { text: words }), server.emit("turn.started", { turnId: "t" + words.length }));
      await page.route("**/prompt", async (route) => {
        names.push(route.request().headers()["x-request-id"]);
        if (names.length > 1) return (await route.fulfill({ json: { turnId: "t" + words.length } }), told());
        if (noted) begin();
        else setTimeout(begin, 500);
        await page.waitForTimeout(150);
        await route.abort();
      });
      await box(page).fill(words);
      await box(page).press("Enter");
      await over;
      await page.waitForTimeout(200);
      assert.equal(await box(page).inputValue(), "");
      assert.equal(await page.locator('[data-row="you"]').getByText(words).count(), 1);
      await page.getByRole("button", { name: "Stop" }).waitFor();
      assert.equal(await page.getByRole("alert").count(), 0);
      assert.ok(names[0] && names[0] === names[1], "the same name both times");
      await page.unroute("**/prompt");
      server.emit("turn.ended", { turnId: "t" + words.length, stopReason: "end_turn" });
      await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    }
  }, { expected: /ERR_FAILED/ });

  await flow("the connection drops while he sends: his message is there once, with all that followed", "fix-verified", async (page) => {
    let answer;
    await page.route("**/prompt", (route) => { answer = route; });
    const mine = page.locator('[data-row="you"]').getByText("And the monthly one?");
    // A phone's clock may be ahead of the computer's.
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 60_000; });
    await box(page).fill("And the monthly one?");
    await box(page).press("Enter");
    await mine.waitFor({ timeout: 400 });
    server.drop();
    server.emit("user.message", { text: "And the monthly one?" });
    server.emit("turn.started", { turnId: "t9" });
    server.emit("message.delta", { role: "agent", messageId: "m9", text: "I look at the monthly one now. " });
    await page.getByText("I look at the monthly one now.").waitFor();
    assert.equal(await mine.count(), 1);
    await answer.abort();
    await page.waitForTimeout(300);
    assert.equal(await mine.count(), 1);
    assert.equal(await box(page).inputValue(), "");
    assert.equal(await page.getByRole("alert").count(), 0);
    await page.getByRole("button", { name: "Stop" }).waitFor();
  }, { expected: /ERR_/ });

  await flow("a double or triple click is one click, whatever takes the place of what he pressed", "unchecked", async (page, calls) => {
    const often = async (button) => {
      const { x, y, width, height } = await button.boundingBox();
      await page.mouse.move(x + width / 2, y + height / 2);
      for (const clickCount of [1, 2, 3]) {
        await page.mouse.down({ clickCount });
        await page.mouse.up({ clickCount });
        await page.waitForTimeout(80);
      }
      await page.waitForTimeout(300);
    };
    const posts = (end) => calls.filter(([p]) => p.endsWith(end)).length;
    await page.getByRole("button", { name: "Undo", exact: true }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await often(page.getByRole("button", { name: "Undo", exact: true }));
    assert.equal(posts("/undo"), 0, "he has not said yes to Undo");
    await page.getByRole("button", { name: /^Undo 2 files/ }).click();
    await page.getByText("Undone: 1 file put back").waitFor();
    for (const id of ["q1", "q2"]) server.emit("ask", { id, kind: "command", from: "main", title: "Run this command?", command: "make " + id, options: [{ id: "yes", label: "Yes", tone: "primary" }, { id: "no", label: "No" }], freeText: false });
    await page.getByRole("button", { name: "Yes" }).nth(1).waitFor();
    await page.waitForTimeout(500);
    await often(page.getByRole("button", { name: "Yes" }).first());
    await page.waitForTimeout(400);
    assert.equal(posts("/answer"), 1, "he has not read the second one");
    await page.getByRole("button", { name: "Yes" }).click();
    await page.getByRole("button", { name: "Yes" }).waitFor({ state: "detached" });
    await box(page).fill("Go on");
    await often(page.getByRole("button", { name: "Send" }));
    assert.deepEqual([posts("/prompt"), posts("/cancel")], [1, 0]);
    await box(page).fill("In blue");
    await often(page.getByRole("button", { name: "Send" }));
    assert.deepEqual([posts("/steer"), posts("/cancel")], [1, 0]);
    await page.getByRole("button", { name: "Stop" }).click();
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    assert.equal(posts("/cancel"), 1);
  });

  await flow("what he adds to running work stands there at once, waits until taken, and once under Stopped after Stop", "big-job", async (page) => {
    const rows = page.locator('[data-row="you"]');
    const row = (text) => rows.filter({ hasText: text });
    const answers = [];
    await page.route("**/steer", (route) => answers.push(route));
    await go(page, "Why the PDF is cut off");
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    await go(page, "Add CSV export to reports");
    await page.getByRole("button", { name: "Stop" }).waitFor();
    for (const words of ["Also the totals", "And in bold"]) {
      await box(page).fill(words);
      await box(page).press("Enter");
      await row(words).getByText("Waiting", { exact: true }).waitFor({ timeout: 400 });
    }
    assert.equal(await box(page).inputValue(), "");
    server.emit("turn.steered", { text: "Also the totals", id: "a1" });
    server.emit("turn.steered", { text: "And in bold", id: "a2" });
    await answers[0].fulfill({ json: { ok: true } });
    await answers[1].fulfill({ json: { ok: true } });
    await page.waitForTimeout(200);
    assert.equal(await rows.filter({ hasText: /totals|bold/ }).count(), 2);
    server.emit("turn.taken", { ids: ["a1"] });
    await row("Also the totals").getByText("Waiting", { exact: true }).waitFor({ state: "detached" });
    assert.equal(await row("And in bold").getByText("Waiting", { exact: true }).count(), 1);
    await page.getByRole("button", { name: "Stop" }).click();
    // As the server does it: the old work has ended before what was left over starts again.
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    server.emit("user.message", { text: "And in bold", again: ["a2"] });
    server.emit("turn.started", { turnId: "t9" });
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor();
    await page.waitForTimeout(200);
    assert.equal(await row("And in bold").count(), 1);
    assert.equal(await row("And in bold").getByText("Waiting", { exact: true }).count(), 0);
    await box(page).fill("One more");
    await box(page).press("Enter");
    // Bounded, so that a send that never leaves is said instead of holding up every flow after this one.
    for (let i = 0; i < 250 && answers.length < 3; i++) await page.waitForTimeout(20);
    assert.equal(answers.length, 3, "the third message was not sent");
    await answers[2].fulfill({ status: 409, json: { error: "The run was closed." } });
    await page.getByRole("alert").getByText("Could not send: The run was closed.").waitFor();
    assert.equal(await box(page).inputValue(), "One more");
    assert.equal(await row("One more").count(), 0);
  }, { expected: /409/ });
  await flow("a picture can be added while it works", "big-job", async (page, calls) => {
    await page.getByRole("button", { name: "Stop" }).waitFor();
    await box(page).evaluate((el) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await page.getByRole("button", { name: "Remove shot.png" }).waitFor();
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByRole("img").waitFor();
    assert.equal(sent(calls, "/steer").images[0].mimeType, "image/png");
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Remove shot.png" }).count(), 0);
  });
  await flow("a big pasted picture takes no words with it, and the paperclip is there while it works", "big-job", async (page) => {
    await page.getByRole("button", { name: "Stop" }).waitFor();
    assert.ok(await page.getByRole("button", { name: "Add a picture" }).isEnabled(), "a picture can be added now too");
    await box(page).click();
    // He pastes and goes on talking while the picture is still being read.
    await box(page).evaluate((el) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(4_000_000)], "big.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      document.execCommand("insertText", false, "make this one blue");
    });
    await page.getByRole("button", { name: "Remove big.png" }).waitFor();
    assert.equal(await box(page).inputValue(), "make this one blue");
  });
  await flow("an answer and a block of code are copied with one press, and the answer says which model gave it in how long", "fix-verified", async (page) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const copied = () => page.evaluate(() => navigator.clipboard.readText());
    server.emit("user.message", { text: "And the command?" });
    server.emit("turn.started", { turnId: "c1", at: 0 });
    server.emit("message.delta", { role: "agent", messageId: "c", text: "Run this:\n\n```sh\nnpm test\n```\n\nThat is all." });
    await page.waitForTimeout(1200);
    server.emit("turn.ended", { turnId: "c1", stopReason: "end_turn", model: "gpt-6-luna", connection: "chatgpt" });
    const answers = page.getByRole("button", { name: "Copy the answer" });
    await answers.nth(1).waitFor();
    const last = answers.last();
    assert.equal(await last.evaluate((el) => getComputedStyle(el.parentElement).opacity), "1", "on the last one it is always there");
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
    assert.equal(await answers.first().evaluate((el) => getComputedStyle(el.parentElement).opacity), "0");
    await answers.first().focus();
    await page.waitForTimeout(300);
    assert.equal(await answers.first().evaluate((el) => getComputedStyle(el.parentElement).opacity), "1", "by keyboard too");
    assert.match(await last.locator("..").innerText(), /^[A-Za-z0-9 .-]+, [\d.]+\s(s|min)/);
    await last.click();
    assert.equal(await copied(), "Run this:\n\n```sh\nnpm test\n```\n\nThat is all.");
    await page.getByRole("button", { name: "Copied" }).waitFor();
    await page.getByRole("button", { name: "Copy this code" }).last().click();
    assert.equal(await copied(), "npm test");
  });
  await flow("another window was faster: his words here come back, and the work of the other one goes on", "fix-verified", async (page) => {
    let answer;
    await page.route("**/prompt", (route) => { answer = route; });
    const said = (text) => page.locator('[data-row="you"]').getByText(text);
    await box(page).fill("The long one from here");
    await box(page).press("Enter");
    await said("The long one from here").waitFor({ timeout: 400 });
    server.emit("user.message", { text: "From the other window" });
    server.emit("turn.started", { turnId: "t9" });
    await said("From the other window").waitFor();
    assert.equal(await said("The long one from here").count(), 1, "still on its way");
    await answer.fulfill({ status: 409, json: { error: "This run is already working." } });
    await page.getByRole("alert").getByText("Could not send: This run is already working.").waitFor();
    assert.equal(await box(page).inputValue(), "The long one from here");
    assert.equal(await said("The long one from here").count(), 0);
    assert.equal(await said("From the other window").count(), 1);
    assert.equal(await page.getByText("Thinking", { exact: true }).first().isVisible(), true);
    await box(page).fill("");
    await page.getByRole("button", { name: "Stop" }).waitFor();
  }, { expected: /409/ });

  await flow("the answer and the connection get lost together: the run itself is asked whether it has his message", "fix-verified", async (page) => {
    const mine = page.locator('[data-row="you"]').getByText("And the monthly one?");
    let arrives = true;
    await page.route("**/prompt", async (route) => {
      server.drop();
      if (arrives) server.emit("user.message", { text: "And the monthly one?" });
      if (arrives) server.emit("turn.started", { turnId: "t9" });
      arrives = false;
      await route.abort("connectionreset");
    });
    await box(page).fill("And the monthly one?");
    await box(page).press("Enter");
    await page.waitForTimeout(2200);
    assert.equal(await box(page).inputValue(), "");
    assert.equal(await mine.count(), 1);
    assert.equal(await page.getByText(/Could not send/).count(), 0);
    server.emit("turn.ended", { turnId: "t9", stopReason: "end_turn" });
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    await box(page).fill("And the yearly one?");
    await box(page).press("Enter");
    await page.getByRole("alert").getByText("Could not send: Stolos does not answer.").waitFor();
    assert.equal(await box(page).inputValue(), "And the yearly one?");
  }, { expected: /ERR_|409/ });

  await flow("what he sends comes into view, wherever he had scrolled to", "long-run", async (page) => {
    const view = page.getByRole("region", { name: "Conversation" });
    await view.hover();
    await page.mouse.wheel(0, -2500);
    await page.getByRole("button", { name: "Go to the newest" }).waitFor();
    await box(page).fill("And now the last part");
    await box(page).press("Enter");
    const mine = page.locator('[data-row="you"]').getByText("And now the last part");
    await mine.waitFor();
    await page.waitForTimeout(700);
    const [row, all] = [await mine.boundingBox(), await view.boundingBox()];
    assert.ok(row.y >= all.y && row.y + row.height <= all.y + all.height, "at " + row.y + " of " + all.y + " to " + (all.y + all.height));
  });
}
