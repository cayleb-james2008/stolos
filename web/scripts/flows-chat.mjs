// The chat itself: how long an answer took, what the agent is doing, and what his own messages offer.
import assert from "node:assert/strict";
import { box, flow, server } from "./flow-kit.mjs";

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
    await page.getByText("Footer done.").waitFor();
    assert.match(await under("Footer done.").innerText(), /\b[34] s$/);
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
    await page.getByText("Header done.").waitFor();
    assert.match(await under("Header done.").innerText(), /\b0\.\d s$/);
  });
}
