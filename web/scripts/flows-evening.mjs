// An evening with it: words said where no field takes them, a page he pastes, a run that waits elsewhere, a start that fails.
import assert from "node:assert/strict";
import { box, flow, panel, server } from "./flow-kit.mjs";

const say = (page, words) => page.keyboard.type(words, { delay: 2 });
const answers = (calls) => calls.filter(([p]) => p.endsWith("/answer")).map(([, body]) => body);

async function lost() {
  await flow("the search, closed in any way, leaves him writing where he was", "fix-verified", async (page) => {
    const search = page.getByRole("dialog", { name: "Search" });
    const ways = {
      Escape: () => page.keyboard.press("Escape"),
      "its own key": () => page.keyboard.press("Control+k"),
      "a click beside it": () => page.mouse.click(1400, 880),
      // As it is with a real key: no cursor comes back with the keyboard.
      "the browser": () => page.evaluate(() => document.querySelector("dialog[open]").close()),
    };
    for (const [how, close] of Object.entries(ways)) {
      await box(page).fill("This and that");
      await box(page).evaluate((el) => el.setSelectionRange(4, 4));
      await page.keyboard.press("Control+k");
      await search.waitFor();
      await close();
      await search.waitFor({ state: "hidden" });
      // Nobody talks within the same blink in which it closes.
      await page.waitForTimeout(100);
      await say(page, ", here,");
      const now = await box(page).inputValue();
      assert.ok(now === "This, here, and that", how + ": " + JSON.stringify(now));
    }
    await box(page).fill("");
  });

  await flow("what he says while the cursor stands in the model search goes into the message box, once", "fix-verified", async (page) => {
    const open = async () => {
      await page.getByRole("button", { name: /^Model:/ }).click();
      await page.getByLabel("Search models").waitFor();
    };
    const closed = () => page.getByLabel("Search models").waitFor({ state: "hidden" });
    await open();
    await say(page, "and please take the newsletter out, it looks cheap");
    await closed();
    assert.equal(await box(page).inputValue(), "and please take the newsletter out, it looks cheap");
    await open();
    await say(page, "also bigger photos");
    await page.keyboard.press("Escape");
    await closed();
    assert.equal(await box(page).inputValue(), "and please take the newsletter out, it looks cheap also bigger photos");
    // A search stays a search, whether it finds something or not.
    for (const words of ["gpt 6", "nothing like it"]) {
      await box(page).fill("");
      await open();
      await say(page, words.slice(0, words === "gpt 6" ? undefined : 12));
      await page.keyboard.press("Escape");
      await closed();
      assert.equal(await box(page).inputValue(), "", words);
    }
  });
}

const PAGE = "# Hand-over: the shop\n\n## Goal\nA real shop, **not a demo**.\n\n## Left\n1. The menu\n2. The `speed`\n\n" + "More about it, in his words. ".repeat(70) + "\n\n## Next\nThe tidy part comes first.";

async function pasted() {
  await flow("a page he pasted is set as one, folded to its beginning, and a search opens it where it found something", "fix-verified", async (page) => {
    server.emit("user.message", { text: PAGE });
    server.emit("turn.started", { turnId: "p1" });
    server.emit("turn.ended", { turnId: "p1", stopReason: "end_turn" });
    const mine = page.locator("[data-mine]").last(), tall = async () => (await mine.boundingBox()).height;
    await mine.getByRole("heading", { name: "Hand-over: the shop" }).waitFor();
    assert.ok(!/[#*`]/.test(await mine.innerText()), "no marks are left");
    const folded = await tall();
    assert.ok(folded < 320, "it is " + folded + " px high");
    await mine.getByRole("button", { name: "Read more" }).click();
    await page.waitForTimeout(250);
    assert.ok((await tall()) > folded + 200);
    await mine.getByRole("button", { name: "Show less" }).click();
    await page.waitForTimeout(250);
    assert.equal(await tall(), folded);
    assert.ok((await mine.boundingBox()).y > 40, "its beginning is at " + (await mine.boundingBox()).y);
    await page.route("**/api/search/runs*", (r) => r.fulfill({ json: { results: [{ sessionId: "s1", sessionTitle: "Fix Sunday in the weekly report", seq: 900, kind: "You", snippet: "The tidy part comes first." }] } }));
    await page.keyboard.press("Control+k");
    await say(page, "tidy part");
    await page.waitForTimeout(400);
    await page.getByRole("option", { name: /tidy part/ }).first().click();
    await page.waitForFunction(() => CSS.highlights.get("found")?.size, null, { timeout: 4000 });
    assert.equal(await mine.getByRole("button", { name: "Show less" }).count(), 1);
    const at = await page.evaluate(() => {
      const view = document.querySelector('[aria-label="Conversation"]').getBoundingClientRect(), words = [...CSS.highlights.get("found")][0].getBoundingClientRect();
      return words.top > view.top && words.bottom < view.bottom;
    });
    assert.ok(at, "the words it found are in view");
  });

  await flow("what he says himself stands there as he said it, stars and signs and all", "fix-verified", async (page) => {
    const said = "take 5 * 3 * 2 and call it `x`\n- not a list to me";
    server.emit("user.message", { text: said });
    await page.locator("[data-mine]").last().getByText("take 5 * 3 * 2").waitFor();
    assert.equal(await page.locator("[data-mine]").last().innerText(), said);
  });
}

async function elsewhere() {
  await flow("where the run list is away its button shows that another run waits for him", "fix-verified", async (page) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await panel(page);
    const button = page.getByRole("button", { name: "Projects and runs" }), mark = button.getByRole("img");
    await button.waitFor();
    const stands = (status, more = {}) => server.emit("session.updated", { session: { id: "o2", projectId: "p1", title: "Dark mode for the reports", turns: 1, mode: "auto", createdAt: Date.now(), updatedAt: Date.now(), status, unseen: false, ...more } }, "o2");
    stands("running");
    await page.waitForTimeout(150);
    assert.equal(await mark.count(), 0, "one that works needs no eye of his: " + (await button.innerHTML()));
    stands("attention");
    await button.getByRole("img", { name: "Needs you" }).waitFor();
    stands("idle", { unseen: true });
    await button.getByRole("img", { name: "Finished" }).waitFor();
    stands("idle");
    await mark.waitFor({ state: "detached" });
  });

  await flow("a question about the step that waits is answered by the agent, a wish waits for his yes", "fix-verified", async (page, calls) => {
    server.emit("user.message", { text: "Clean up the photos" });
    server.emit("turn.started", { turnId: "q1" });
    server.emit("tool.call", { tool: { toolCallId: "q1c", kind: "execute", rawInput: { command: "sh tidy.sh" }, status: "in_progress" } });
    server.emit("ask", { id: "q", kind: "command", from: "main", title: "May it run this?", command: "sh tidy.sh", options: [{ id: "yes", label: "Yes", tone: "primary" }, { id: "no", label: "No", tone: "danger" }], freeText: true });
    await page.getByPlaceholder("Yes, no, or something to add").waitFor();
    await page.waitForTimeout(1700);
    await box(page).fill("and put the phone number in the footer");
    await box(page).press("Enter");
    await page.locator("[data-mine]").getByText("and put the phone number in the footer").waitFor();
    assert.deepEqual(answers(calls), []);
    const asked = "hmm i am not really sure what that is, what does it do exactly and do i need it";
    await box(page).fill(asked);
    await box(page).press("Enter");
    await page.getByText("You answered “" + asked + "”").waitFor();
    assert.deepEqual(answers(calls), [{ id: "q", choice: "reply", text: asked }]);
  });
}

async function failing() {
  await flow("a first message that cannot start says why, keeps his words, and the note goes when the next one is through", "empty", async (page) => {
    const why = "The project folder is gone: ~/Work/shop. Put it back, or add it again from its new place.";
    await page.route("**/prompt", (route) => route.fulfill({ status: 409, json: { error: why } }));
    await box(page).fill("put the number in the footer");
    await box(page).press("Enter");
    const note = page.getByRole("alert").filter({ hasText: "The project folder is gone" });
    await note.waitFor();
    assert.equal(await box(page).inputValue(), "put the number in the footer");
    await page.unroute("**/prompt");
    await box(page).press("Enter");
    await page.locator("[data-mine]").getByText("put the number in the footer").waitFor();
    await note.waitFor({ state: "detached" });
  }, { expected: /409/ });
}

async function longPlan() {
  await flow("a list of any length keeps its bar inside its card, also in the narrowest side", "fix-verified", async (page) => {
    const card = page.getByRole("region", { name: "Progress" });
    for (const many of [5, 50, 51, 76, 300]) {
      server.emit("plan", { steps: Array.from({ length: many }, (_, i) => ({ text: "Point " + (i + 1), state: i % 9 ? "done" : "todo" })) });
      if (!(await card.isVisible())) await panel(page);
      await card.getByText("of " + many + " done").waitFor();
      for (const width of [1440, 1306, 800]) {
        await page.setViewportSize({ width, height: 900 });
        await card.waitFor();
        const [inside, bar] = await card.evaluate((el) => [el.getBoundingClientRect().right - 16, Math.max(...[...el.querySelectorAll('[role="img"][aria-label*="steps done"] *')].map((x) => x.getBoundingClientRect().right))]);
        assert.ok(bar <= inside + 0.5 && bar > 0, many + " points at " + width + ": the bar ends at " + bar + ", the card at " + inside);
      }
    }
  });
}

export async function evening() {
  await lost();
  await pasted();
  await elsewhere();
  await failing();
  await longPlan();
}