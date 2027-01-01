// How it feels: what he does is answered at once, nothing jumps, and who asks for less movement gets none.
import assert from "node:assert/strict";
import { box, flow, go, sent, server, steps } from "./flow-kit.mjs";

export async function feel() {
  await flow("a check goes on while he looks at another run, and says that it is being stopped", "unchecked", async (page) => {
    let answer;
    await page.route("**/cancel", (route) => { answer = route; });
    const check = (state, line) => server.emit("check", { id: "now", turnId: "t1", by: "stolos", when: "after", command: "npm test", state, line });
    check("running", "");
    await page.getByRole("button", { name: "Checking" }).waitFor();
    await go(page, "Why the PDF is cut off");
    await page.getByRole("button", { name: "Checking" }).waitFor({ state: "detached" });
    await go(page, "Reword the empty states");
    await page.getByRole("button", { name: "Checking" }).waitFor();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await page.getByRole("button", { name: "Stopping" }).waitFor({ timeout: 400 });
    await answer.fulfill({ json: { ok: true } });
    check("failed", "Stopped");
    await page.getByRole("button", { name: "Check now" }).waitFor();
  });

  await flow("by keyboard he never loses his place when the button he pressed goes away", "unchecked", async (page) => {
    const at = () => page.evaluate(() => document.activeElement?.closest("[data-result]") ? "card: " + document.activeElement.textContent : document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName);
    await page.getByRole("button", { name: "Check now" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Checking" }).waitFor();
    assert.match(await at(), /^card: Checking/);
    await page.getByRole("heading", { name: "Done and checked" }).waitFor();
    await page.waitForTimeout(300);
    assert.match(await at(), /^card: /);
    await page.getByRole("button", { name: "Undo", exact: true }).focus();
    await page.keyboard.press("Enter");
    assert.match(await at(), /^card: Keep them/, "the careful answer");
    await page.keyboard.press("Enter");
    assert.match(await at(), /^card: Undo$/);
    server.emit("ask", { id: "q9", kind: "question", from: "main", title: "Which day?", options: [{ id: "mon", label: "Monday" }] });
    await page.getByRole("button", { name: "Monday" }).focus();
    await page.keyboard.press("Enter");
    await page.getByText(/You answered/).waitFor();
    await page.waitForTimeout(100);
    assert.equal(await at(), "Message");
  });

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
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    assert.equal(calls.filter(([p]) => p.endsWith("/undo")).length, 1);
  });

  await flow("nothing jumps: words that stream in, a row that opens and closes, another run", "fix-verified", async (page) => {
    // A run that was just opened finds its heights at once. What must not jump is what arrives after that.
    await page.waitForTimeout(600);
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
      // Without movement every transition still takes 0.01 ms, which a look at the right moment catches and nobody sees.
      const names = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect.getComputedTiming().duration >= 1).map((a) => (a.animationName ?? a.transitionProperty ?? "script") + " on " + a.effect.target?.className));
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

  await flow("the Working time is right after he has looked at another run", "fix-verified", async (page) => {
    const time = async () => {
      const [m, s] = (await page.getByRole("banner").or(page.locator("main header")).first().innerText()).match(/Working\s+(\d+):(\d\d)/).slice(1);
      return Number(m) * 60 + Number(s);
    };
    server.emit("user.message", { text: "A long one" });
    server.emit("turn.started", { turnId: "w1" });
    const began = Date.now();
    await page.getByText("Working").first().waitFor();
    await page.waitForTimeout(1500);
    await go(page, "Why the PDF is cut off");
    await page.waitForTimeout(3000);
    await go(page, "Fix Sunday in the weekly report");
    await page.waitForTimeout(400);
    const passed = (Date.now() - began) / 1000;
    const shown = await time();
    assert.ok(Math.abs(shown - passed) <= 1.5, shown + " s shown after " + passed.toFixed(1) + " s");
  });

  await flow("Enter in the search right after typing opens the first hit, also one only said in a run", "fix-verified", async (page) => {
    const open = () => page.locator("[aria-current=true]").innerText();
    const opened = (title) => page.waitForFunction((t) => document.querySelector("[aria-current=true]")?.textContent.startsWith(t), title, { timeout: 2000 });
    const search = async (words) => {
      await page.keyboard.press("Control+k");
      await page.keyboard.type(words);
      await page.keyboard.press("Enter");
    };
    await page.locator("[data-row]").first().waitFor();
    await search("why the pdf");
    await opened("Why the PDF");
    await go(page, "Fix Sunday in the weekly report");
    // No title, action or project says "overlaps": only what was said in that run, which the server is asked for.
    await search("overlaps");
    await opened("Why the PDF");
    assert.equal(await page.getByRole("combobox", { name: /^Search/ }).count(), 0, "the search closed");
    // Typing on after Enter takes that Enter back.
    await go(page, "Fix Sunday in the weekly report");
    const answers = [];
    await page.route("**/api/search/runs*", (route) => { answers.push(route); });
    await search("overlaps");
    await page.keyboard.type(" and more");
    await page.waitForTimeout(400);
    for (const route of answers) await route.fulfill({ json: { results: [{ sessionId: "o1", sessionTitle: "Why the PDF is cut off", seq: 4, kind: "Fleet", snippet: "overlaps and more" }] } }).catch(() => {});
    await page.getByRole("option", { name: /overlaps and more/ }).waitFor();
    assert.match(await open(), /^Fix Sunday/);
    await page.keyboard.press("Escape");
    // So does leaving.
    answers.length = 0;
    await search("overlaps");
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    for (const route of answers) await route.fulfill({ json: { results: [{ sessionId: "o1", sessionTitle: "Why the PDF is cut off", seq: 4, kind: "Fleet", snippet: "overlaps" }] } }).catch(() => {});
    await page.waitForTimeout(400);
    assert.match(await open(), /^Fix Sunday/);
    // An Enter that found nothing is over: what turns up later is not opened by it.
    await page.unroute("**/api/search/runs*");
    await search("zebra");
    await page.getByText("Nothing matches in names or in what you said.").waitFor();
    server.emit("session.created", { session: { id: "z1", projectId: "p1", title: "zebra crossing", status: "idle", createdAt: 1, updatedAt: 1, turns: 1 } }, "z1");
    await page.getByRole("option", { name: /zebra crossing/ }).waitFor();
    await page.waitForTimeout(300);
    assert.match(await open(), /^Fix Sunday/);
  });

  await flow("Stop stands beside Send for as long as it works, and Send never moves or turns into anything else", "fix-verified", async (page, calls) => {
    const send = page.getByRole("button", { name: "Send", exact: true });
    const stop = page.getByRole("button", { name: "Stop", exact: true });
    const posted = (end) => calls.filter(([p]) => p.endsWith(end)).length;
    await page.locator("[data-row]").first().waitFor();
    const at = await send.boundingBox();
    assert.equal(await stop.count(), 0);
    server.emit("user.message", { text: "Work" });
    server.emit("turn.started", { turnId: "x1" });
    await stop.waitFor();
    const still = async (when) => {
      assert.deepEqual(await send.boundingBox(), at, "Send moved " + when);
      const beside = await stop.boundingBox();
      assert.ok(beside.x + beside.width <= at.x && at.x - beside.x - beside.width < 12, "Stop is just left of Send " + when);
    };
    await still("with nothing typed");
    assert.equal(await send.isDisabled(), true);
    await box(page).fill("also the totals");
    await still("with words typed");
    assert.equal(await send.isDisabled(), false);
    assert.equal(posted("/cancel"), 0);
    await stop.click();
    await page.waitForTimeout(200);
    assert.equal(posted("/cancel"), 1);
    assert.equal(await box(page).inputValue(), "also the totals", "what he typed stays");
    server.emit("turn.ended", { turnId: "x1", stopReason: "cancelled" });
    await stop.waitFor({ state: "detached" });
    assert.deepEqual(await send.boundingBox(), at);
    // A double click on Send sends once and stops nothing.
    await send.dblclick();
    await page.waitForTimeout(300);
    assert.equal(posted("/prompt"), 1);
    assert.equal(posted("/cancel"), 1);
  });

  await flow("a message that still waits here can be taken back into the box; one the agent has cannot", "fix-verified", async (page, calls) => {
    const row = (text) => page.locator('[data-row="you"]').filter({ hasText: text });
    const back = (text) => row(text).getByRole("button", { name: "Take back" });
    await page.locator("[data-row]").first().waitFor();
    server.emit("user.message", { text: "Work" });
    server.emit("turn.started", { turnId: "k" });
    server.emit("turn.steered", { text: "already with it", id: "k1" });
    server.emit("turn.steered", { text: "also the cart", id: "k2" });
    server.emit("turn.held", { turnId: "k", id: "k2" });
    await back("also the cart").waitFor();
    await row("also the cart").getByText("Waiting", { exact: true }).waitFor();
    assert.equal(await back("already with it").count(), 0);
    await box(page).fill("and soon");
    await back("also the cart").click();
    await row("also the cart").waitFor({ state: "detached" });
    assert.deepEqual(sent(calls, "/takeback"), { id: "k2" });
    await page.waitForFunction(() => document.activeElement?.value === "also the cart\nand soon");
    // Gone meanwhile: the server says so, and nothing moves.
    server.emit("turn.steered", { text: "too late", id: "k3" });
    server.emit("turn.held", { turnId: "k", id: "k3" });
    await page.route("**/takeback", (route) => route.fulfill({ status: 409, json: { error: "It has already gone to the agent." } }));
    await back("too late").click();
    await page.getByText("It has already gone to the agent.").first().waitFor();
    assert.equal(await row("too late").count(), 1);
    assert.equal(await box(page).inputValue(), "also the cart\nand soon");
    server.emit("turn.taken", { ids: ["k3"] });
    await back("too late").waitFor({ state: "detached" });
    // The work ends with one that never left: it still waits, and there is nothing left to take it from.
    server.emit("turn.steered", { text: "never left", id: "k4" });
    server.emit("turn.held", { turnId: "k", id: "k4" });
    await back("never left").waitFor();
    server.emit("turn.ended", { turnId: "k", stopReason: "connection_lost", unheard: ["k4"] });
    await back("never left").waitFor({ state: "detached" });
    await row("never left").getByText("Waiting", { exact: true }).waitFor();
  }, { expected: /Failed to load resource/ });
}
