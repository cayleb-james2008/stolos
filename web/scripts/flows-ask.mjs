// A question from the agent: rows that look like what they are, one box for his own words, and a way past it.
import assert from "node:assert/strict";
import { box, flow, server } from "./flow-kit.mjs";

const SKIPPED = "I closed this question without answering. That is not a yes: go on with what does not need it.";

export async function asking() {
  await flow("a question shows rows that read as buttons, takes his words from the message box, and can be skipped", "question", async (page, calls) => {
    const card = (title) => page.getByRole("region", { name: new RegExp("asks: " + title) });
    const first = page.locator("[data-ask]").first();
    const answers = () => calls.filter(([p]) => p.endsWith("/answer")).map(([, body]) => body);
    const mine = (on) => on.getByText("What you send answers this one");
    await first.waitFor();
    assert.equal(await mine(first).count(), 0, "with one there is no doubt which");
    server.emit("ask", { id: "q2", kind: "question", from: "main", title: "And which colour?", options: [{ id: "Blue", label: "Blue" }, { id: "Red", label: "Red" }], freeText: true });
    const second = card("And which colour\\?").first();
    await second.waitFor();
    await mine(first).waitFor();
    assert.equal(await mine(second).count(), 0);
    // No round marks, no second box for words, and each choice has the edge of a button.
    const rows = first.getByRole("button", { name: /columns?/ });
    assert.ok(await rows.count() >= 2);
    assert.equal(await rows.first().locator("span.rounded-full").count(), 0);
    assert.notEqual(await rows.first().evaluate((el) => getComputedStyle(el).borderTopWidth), "0px");
    assert.equal(await page.locator("[data-ask] input, [data-ask] textarea").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Reply" }).count(), 0);
    // He dictates: a number picks nothing.
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.type("2", { delay: 5 });
    await page.waitForTimeout(200);
    assert.equal(answers().length, 0);
    assert.equal(await box(page).inputValue(), "2");
    await box(page).fill("");
    await second.getByRole("button", { name: "Skip" }).click();
    await page.getByText("You skipped: And which colour?").waitFor();
    assert.deepEqual(answers().at(-1), { id: "q2", choice: "reply", text: SKIPPED });
    // A command to allow is not a question: it is answered, not skipped.
    server.emit("ask", { id: "c1", kind: "command", from: "main", title: "Run this check?", command: "npm test", options: [{ id: "yes", label: "Yes", tone: "primary" }, { id: "no", label: "No" }], freeText: true });
    const command = card("Run this check\\?").first();
    await command.waitFor();
    assert.equal(await command.getByRole("button", { name: "Skip" }).count(), 0);
    await box(page).fill("two columns please");
    await box(page).press("Enter");
    await page.getByText("You answered two columns please").waitFor();
    assert.deepEqual(answers().at(-1), { id: "q1", choice: "reply", text: "two columns please" });
  });
}
