// A day with it: his spoken yes, what is not done, where a search brings him, and words that are not lost.
import assert from "node:assert/strict";
import { box, flow, go, panel, sent, server } from "./flow-kit.mjs";

const card = (id, more = {}) => server.emit("ask", { id, kind: "command", from: "main", title: "May it run this?", command: "npm test", options: [{ id: "yes", label: "Yes", tone: "primary" }, { id: "always", label: "Always" }, { id: "no", label: "No", tone: "danger" }], freeText: true, ...more });
const working = (turn) => {
  server.emit("user.message", { text: "Tidy the totals" });
  server.emit("turn.started", { turnId: turn });
  server.emit("tool.call", { tool: { toolCallId: turn + "c", kind: "execute", rawInput: { command: "npm test" }, status: "in_progress" } });
};
const answers = (calls) => calls.filter(([p]) => p.endsWith("/answer")).map(([, body]) => body);
const steers = (calls) => calls.filter(([p]) => p.endsWith("/steer")).map(([, body]) => body.text);

async function saying() {
  await flow("a yes in his own words is a yes, one with more in it is read before the step runs, and a doubt answers nothing", "fix-verified", async (page, calls) => {
    working("y1");
    card("c1");
    const field = page.getByRole("textbox", { name: /^Your answer to/ });
    const say = async (words) => {
      await field.fill(words);
      await field.press("Enter");
    };
    await say("yes go ahead, that is fine with me");
    await page.getByText("You said yes to: running a check").waitFor();
    assert.deepEqual(answers(calls), [{ id: "c1", choice: "yes" }]);
    card("c2");
    await say("yes but not in that folder");
    await page.getByText("You answered “yes but not in that folder” to: running a check").waitFor();
    assert.deepEqual(answers(calls).at(-1), { id: "c2", choice: "reply", text: "yes but not in that folder" });
    card("c3");
    await say("not sure");
    await page.getByRole("alert").getByText("Is that a yes or a no?").waitFor();
    assert.deepEqual([answers(calls).length, steers(calls)], [2, []], "nothing was answered");
    await page.getByRole("button", { name: "No", exact: true }).click();
    await page.getByText("You said no to: running a check. “not sure”").waitFor();
    assert.deepEqual(answers(calls).at(-1), { id: "c3", choice: "no", text: "not sure" });
    // With a yes, by button or in words, the rest of what he said goes along as it stands.
    card("c4");
    await say("yeah and then push it");
    await page.getByText("yeah and then push it", { exact: true }).waitFor();
    card("c5");
    await field.fill("only the first ten");
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    await page.getByText("only the first ten", { exact: true }).waitFor();
    assert.deepEqual([answers(calls).slice(3), steers(calls)], [[{ id: "c4", choice: "yes" }, { id: "c5", choice: "yes" }], ["yeah and then push it", "only the first ten"]]);
    // Neither a yes nor a no: the agent hears it, and the step waits.
    card("c6");
    await say("what does that do");
    await page.getByText("You answered “what does that do” to: running a check").waitFor();
    assert.deepEqual(answers(calls).at(-1), { id: "c6", choice: "reply", text: "what does that do" });
  });

  await flow("the message box answers what waits for his yes, and says what a message waits for", "fix-verified", async (page, calls) => {
    working("y2");
    card("c1");
    await page.getByPlaceholder("Yes, no, or something to add").waitFor();
    // What came up this moment is not what he is answering.
    await page.waitForTimeout(1700);
    await box(page).fill("yeah sure man go ahead and look at it");
    await box(page).press("Enter");
    await page.getByText("You said yes to: running a check").waitFor();
    assert.deepEqual([answers(calls), steers(calls)], [[{ id: "c1", choice: "yes" }], []], "he said no more than yes");
    card("c2", { command: "rm -rf dist" });
    await page.waitForTimeout(1700);
    await box(page).fill("no, leave that folder alone");
    await box(page).press("Enter");
    await page.getByText("You said no to: deleting files. “no, leave that folder alone”").waitFor();
    assert.deepEqual(answers(calls).at(-1), { id: "c2", choice: "no", text: "no, leave that folder alone" });
    server.emit("tool.update", { tool: { toolCallId: "y2c", status: "failed" } });
    server.emit("turn.ended", { turnId: "y2", stopReason: "end_turn" });
    await page.getByRole("button", { name: /^You said no once/ }).click();
    await page.getByText("You said no", { exact: true }).waitFor();
    assert.equal(await page.locator('[data-row="work"]').last().getByText("Failed").count(), 0);
    working("y3");
    card("c3");
    await page.waitForTimeout(1700);
    server.emit("turn.steered", { text: "and the header in blue", id: "w1" });
    server.emit("turn.held", { id: "w1" });
    await page.getByText("Waiting for your yes or no").waitFor();
    await box(page).fill("make the header blue too");
    await box(page).press("Enter");
    await page.getByText("make the header blue too").waitFor();
    assert.equal(answers(calls).length, 2, "a message is no answer");
  });
}
async function standing() {
  await flow("a run that is not finished is never green, and says why", "fix-verified", async (page) => {
    const list = page.getByRole("navigation");
    const put = (id, more) => server.emit("session.updated", { session: { id, projectId: "p1", status: "idle", turns: 1, createdAt: Date.now(), updatedAt: Date.now(), mode: "auto", ...more } }, id);
    put("o1", { title: "Why the PDF is cut off", unseen: true, left: "a check fails" });
    await list.getByRole("img", { name: "Not finished: a check fails" }).waitFor();
    put("o3", { title: "Hourly forecast chart", left: "stopped" });
    await list.getByRole("img", { name: "Not finished: stopped" }).waitFor();
    assert.equal(await list.getByRole("img", { name: "Finished", exact: true }).count(), 0);
    put("o1", { title: "Why the PDF is cut off", unseen: true });
    await list.getByRole("img", { name: "Finished", exact: true }).waitFor();
  });

  await flow("the side lists only what was not finished, and a click brings his words up", "fix-verified", async (page) => {
    const ask = async (text, turn, stopReason) => {
      await page.waitForTimeout(20);
      server.emit("user.message", { text });
      server.emit("turn.started", { turnId: turn });
      server.emit("message.delta", { role: "agent", messageId: turn, text: "A long answer. ".repeat(200) });
      if (stopReason) server.emit("turn.ended", { turnId: turn, stopReason });
    };
    await ask("Change the header", "a1", "cancelled");
    await ask("Order the rows by name", "a2", "end_turn");
    await ask("Print it on one page", "a3");
    await panel(page);
    const side = page.getByRole("complementary"), list = side.getByRole("region", { name: "Not finished" });
    await side.getByRole("region", { name: "Crew" }).getByText("Working", { exact: true }).waitFor();
    await list.waitFor();
    const rows = (await list.getByRole("button").allInnerTexts()).map((t) => t.replace(/\s*\n\s*/g, " | "));
    assert.deepEqual(rows, ["Change the header | Stopped"]);
    await list.getByRole("button", { name: /^Change the header/ }).click();
    const mine = page.locator('[data-row="you"]').filter({ hasText: "Change the header" });
    await page.waitForTimeout(700);
    const [row, view] = [await mine.boundingBox(), await page.getByRole("region", { name: "Conversation" }).boundingBox()];
    assert.ok(row.y > view.y && row.y + row.height < view.y + view.height, "his words are in sight: " + Math.round(row.y));
  });

  await flow("a picture stands whole in the side, a tall one of a phone too", "tool-picture", async (page) => {
    const tall = '<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844"><rect width="390" height="844" fill="#c8e6c9"/></svg>';
    await page.route("**/pictures/*", (r) => r.fulfill({ contentType: "image/svg+xml", body: tall }));
    server.emit("tool.pictures", { server: "browse", tool: "look", names: ["000002.png"] });
    await panel(page);
    const shots = page.getByRole("region", { name: "Latest pictures" }).getByRole("button");
    await shots.nth(1).waitFor();
    for (const shot of await shots.all()) {
      const [frame, img] = [await shot.boundingBox(), await shot.locator("img").boundingBox()];
      assert.ok(img.y >= frame.y && img.y + img.height <= frame.y + frame.height && img.width <= frame.width, "cut off: " + Math.round(img.height) + " px in " + Math.round(frame.height));
      assert.equal(await shot.locator("img").evaluate((el) => getComputedStyle(el).objectFit), "contain");
    }
  });

  await flow("helpers that work on can be stopped together, and the bar fills as they finish", "fix-verified", async (page, calls) => {
    const helper = (id, state) => server.emit("helper", { id, name: id, role: "", task: "Look around", state, background: true, stops: true, startedAt: Date.now() - 5000, ...(state === "working" ? {} : { endedAt: Date.now() }) });
    server.emit("user.message", { text: "Send three" });
    server.emit("turn.started", { turnId: "h1" });
    for (const id of ["Ada", "Ben", "Cleo"]) helper(id, "working");
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Stop the helpers" }).count(), 0);
    server.emit("turn.ended", { turnId: "h1", stopReason: "end_turn", going: 3 });
    await panel(page);
    const crew = page.getByRole("complementary").getByRole("region", { name: "Crew" });
    await crew.getByText("0 of 3 helpers done").waitFor();
    const filled = () => crew.getByRole("img", { name: /helpers done/ }).evaluate((el) => [...el.children].filter((b) => b.classList.contains("bg-accent")).length);
    assert.equal(await filled(), 0, "nothing looks done yet");
    const order = () => crew.getByRole("button", { name: /^(Ada|Ben|Cleo)/ }).evaluateAll((all) => all.map((b) => b.textContent.slice(0, 3)).join());
    helper("Ada", "done");
    await crew.getByText("1 of 3 helpers done").waitFor();
    assert.deepEqual([await filled(), await order()], [1, "Ada,Ben,Cle"]);
    await page.getByRole("button", { name: "Stop the helpers" }).click();
    await crew.getByRole("button", { name: "Stop all" }).click();
    assert.equal(calls.filter(([p]) => p.endsWith("/stop-helpers")).length, 2);
    for (const id of ["Ben", "Cleo"]) helper(id, "stopped");
    await page.getByRole("button", { name: "Stop the helpers" }).waitFor({ state: "detached" });
  });
}

async function finding() {
  const hit = (page, found) => page.route("**/api/search/runs*", (r) => r.fulfill({ json: { results: [found] } }));
  const marked = (page) => page.evaluate(() => {
    const range = [...(CSS.highlights.get("found") ?? [])][0], view = document.querySelector('[aria-label="Conversation"]').getBoundingClientRect();
    const at = range?.getBoundingClientRect();
    return range ? { text: range.toString(), seen: at.top > view.top && at.bottom < view.bottom } : null;
  });
  const search = async (page, words) => {
    await page.keyboard.press("Control+k");
    await page.keyboard.type(words);
    await page.waitForTimeout(400);
    await page.getByRole("option", { name: new RegExp("tidy part") }).first().click();
  };
  await flow("a search opens the chat at the words it found, also far back", "long-run", async (page) => {
    // The 20th of its requests: each is 121 events long.
    await hit(page, { sessionId: "s1", sessionTitle: "A very long run", seq: 19 * 121 + 1, kind: "You", snippet: "Next: tidy part 20" });
    await search(page, "tidy part 20");
    await page.waitForFunction(() => CSS.highlights.get("found")?.size, null, { timeout: 8000 });
    assert.deepEqual(await marked(page), { text: "tidy part 20", seen: true });
    await page.waitForTimeout(800);
    assert.equal((await marked(page)).seen, true, "and it stays there");
  });
  await flow("words of the agent are found by what they say", "fix-verified", async (page) => {
    server.emit("user.message", { text: "Explain" });
    server.emit("turn.started", { turnId: "f1" });
    server.emit("message.delta", { role: "agent", messageId: "f", text: "The **tidy part** is the footer.\n\n" + "More about it. ".repeat(400) });
    server.emit("turn.ended", { turnId: "f1", stopReason: "end_turn" });
    await hit(page, { sessionId: "s1", sessionTitle: "Fix Sunday in the weekly report", seq: 900, kind: "Fleet", snippet: "The tidy part is the footer." });
    await search(page, "tidy part");
    await page.waitForFunction(() => CSS.highlights.get("found")?.size, null, { timeout: 4000 });
    assert.deepEqual(await marked(page), { text: "tidy part", seen: true });
  });
}

async function keeping() {
  await flow("words he had not sent in a chat that was removed in OpenCode are kept for the next one", "fix-verified", async (page) => {
    await go(page, "Why the PDF is cut off");
    await page.getByRole("banner").or(page.locator("main header")).first().getByText("Why the PDF is cut off").waitFor();
    await box(page).fill("and make the footer smaller");
    await go(page, "Fix Sunday in the weekly report");
    server.emit("session.removed", { id: "o1" }, "o1");
    await page.getByText("“Why the PDF is cut off” was removed in OpenCode. What you had not sent is kept for your next new run.").waitFor();
    await page.getByRole("button", { name: "Dismiss" }).click();
    await page.getByRole("button", { name: /^New run/ }).first().click();
    await page.waitForFunction(() => document.querySelector("textarea")?.value === "and make the footer smaller");
    await box(page).fill("");
  });

  await flow("\"Say what is wrong\" puts him into the message box, behind what he has typed, and once", "fix-verified", async (page) => {
    const say = page.getByRole("button", { name: "Say what is wrong" });
    await say.click();
    assert.equal(await box(page).inputValue(), "Not right: ");
    await page.keyboard.press("Escape");
    assert.equal(await box(page).inputValue(), "", "pressed by mistake: Escape takes it back");
    // Or he goes elsewhere: nothing of his stands there unsent.
    await say.click();
    await go(page, "Why the PDF is cut off");
    await go(page, "Fix Sunday in the weekly report");
    await say.waitFor();
    assert.equal(await box(page).inputValue(), "");
    await say.click();
    await page.keyboard.type("the week is off", { delay: 2 });
    await say.click();
    assert.equal(await box(page).inputValue(), "Not right: the week is off\nNot right: ");
    await say.click();
    assert.equal(await box(page).inputValue(), "Not right: the week is off\nNot right: ");
    await box(page).fill("Not right: the week is off");
    await box(page).press("Enter");
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor();
    assert.equal(await say.count(), 0, "not while it works on that");
  });
}

export async function days() {
  await saying();
  await standing();
  await finding();
  await keeping();
}
