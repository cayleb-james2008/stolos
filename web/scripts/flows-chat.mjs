// The chat itself: how long an answer took, what the agent is doing, and what his own messages offer.
import assert from "node:assert/strict";
import { box, flow, panel, server } from "./flow-kit.mjs";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const working = async (page, id) => {
  await page.locator("[data-row]").first().waitFor();
  server.emit("user.message", { text: "Fix the footer" });
  server.emit("turn.started", { turnId: id });
};
const say = (text, messageId) => server.emit("message.delta", { role: "agent", messageId, text });

export async function chat() {
  await flow("the time under an answer runs from the message it answers", "fix-verified", async (page) => {
    const under = (words) => page.locator('[data-row="agent"]').filter({ hasText: words }).locator("span").last();
    await working(page, "c1");
    say("Footer ", "z1");
    await wait(3000);
    // Added while it worked and folded into what it was already writing: that answer took all of it.
    server.emit("turn.steered", { text: "in blue", id: "a1" });
    server.emit("turn.taken", { ids: ["a1"] });
    say("done.", "z1");
    server.emit("turn.ended", { turnId: "c1", stopReason: "end_turn" });
    await page.locator('[data-row="agent"]').getByText("Footer done.").waitFor();
    assert.match(await under("Footer done.").innerText(), /\b[34]\ss$/);
    // Added while it worked and answered by itself, afterwards: only its own time.
    await working(page, "c2");
    say("Long work on the footer. ", "z2");
    await wait(2000);
    server.emit("turn.steered", { text: "also do the header", id: "a2" });
    await wait(1000);
    server.emit("turn.taken", { ids: ["a2"] });
    await wait(100);
    say("Header done.", "z3");
    server.emit("turn.ended", { turnId: "c2", stopReason: "end_turn" });
    await page.locator('[data-row="agent"]').getByText("Header done.").waitFor();
    assert.match(await under("Header done.").innerText(), /\b0\.\d\ss$/);
  });

  await flow("while a message waits the line still says what the agent is doing", "fix-verified", async (page) => {
    const now = (words) => page.locator("[data-now]").getByText(words, { exact: true }).waitFor({ timeout: 1500 });
    await working(page, "c3");
    await now("Thinking");
    say("The footer is ", "z4");
    await now("Writing");
    server.emit("turn.steered", { text: "in blue", id: "a3" });
    await page.getByText("Waiting", { exact: true }).waitFor();
    await now("Writing");
    say("too low. ", "z4");
    await now("Writing");
    // Taken in: it turns to that until the next words come.
    server.emit("turn.taken", { ids: ["a3"] });
    await now("Thinking");
    say("I will move it.", "z4");
    await now("Writing");
    server.emit("tool.call", { tool: { toolCallId: "k1", kind: "execute", title: "npm test", status: "in_progress" } });
    await now("Running a command");
    server.emit("tool.update", { tool: { toolCallId: "k1", kind: "execute", title: "npm test", status: "completed" } });
    await now("Thinking");
  });

  await flow("his own message has Copy on hover and from the keyboard", "fix-verified", async (page) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const mine = page.locator('[data-row="you"]').first();
    const copy = mine.getByRole("button", { name: "Copy your message" });
    const seen = () => copy.evaluate((el) => new Promise((done) => setTimeout(() => done(Number(getComputedStyle(el).opacity)), 400)));
    await mine.waitFor();
    const words = await mine.locator("p").first().innerText();
    await page.mouse.move(5, 400);
    assert.equal(await seen(), 0);
    await mine.locator("p").first().hover();
    assert.equal(await seen(), 1);
    await copy.click();
    await mine.getByRole("button", { name: "Copied" }).waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), words);
    await page.mouse.move(5, 400);
    await copy.waitFor();
    await page.getByRole("region", { name: "Conversation" }).focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Copy your message");
    assert.equal(await seen(), 1);
  });

  await flow("Memory says how many notes there are, and a program that is not installed is not called signed out", "fix-verified", async (page) => {
    await page.route("**/api/connections", (route) => route.fulfill({ json: { connections: [
      { id: "claude", name: "Claude", state: "signed-out", missing: true, note: "Claude Code is not on this computer.", models: [] },
      { id: "codex", name: "Codex", state: "signed-out", note: "Sign in with Codex.", models: [] },
    ] } }));
    await page.reload();
    await page.locator("[data-row]").first().waitFor();
    await page.getByRole("button", { name: "Settings" }).click();
    const row = (name) => page.getByRole("dialog", { name: "Settings" }).getByRole("listitem").filter({ hasText: name });
    await row("Claude Code is not on this computer.").getByText("Not installed", { exact: true }).waitFor();
    await row("Sign in with Codex.").getByText("Signed out", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    server.emit("memory", { project: "harbor", skills: 2, notes: [], indexStats: { docs: 170, ms: 12 } });
    await panel(page);
    await page.getByRole("tab", { name: /Memory/ }).click();
    await page.getByText("170 notes", { exact: true }).waitFor();
    assert.equal(await page.getByText(/\(12 ms\)/).count(), 0);
  });

  await flow("a helper is labelled with the model the engine named, on one line, and never with a guess", "fix-verified", async (page) => {
    await page.locator("[data-row]").first().waitFor();
    server.emit("turn.started", { turnId: "c5" });
    const helper = (name, more) => server.emit("helper", { id: "helper_" + name, name, role: "reviewer", task: "Look", state: "working", startedAt: Date.now(), steps: 0, ...more });
    helper("Iris", { model: "claude/claude-haiku-4-5" });
    helper("Maximiliana-Alexandrina", { ran: "NVIDIA: Nemotron 3.5 Super VL 120B A12B Vision Instruct (free)" });
    await panel(page);
    await page.getByRole("tab", { name: /Fleet/ }).click();
    const crew = page.getByRole("region", { name: "Crew" });
    const row = (name) => crew.getByRole("button", { name: new RegExp(name) });
    await row("Iris").waitFor();
    assert.equal(await row("Iris").getByText(/haiku/).count(), 0, "an old guess is not shown");
    const label = row("Maximiliana").getByText(/Nemotron/);
    await label.waitFor();
    assert.equal(await label.evaluate((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow), "ellipsis");
    assert.equal((await row("Maximiliana").boundingBox()).height, (await row("Iris").boundingBox()).height);
  });
}
