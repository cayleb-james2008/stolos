// What the start screen does with his first words: picks the folder, lets him change it, adds one from his notes.
import assert from "node:assert/strict";
import { box, flow, focused, sent, server } from "./flow-kit.mjs";

const folderButton = (page, name) => page.getByRole("heading", { name: /What should we do in/ }).getByRole("button", { name, exact: true });

export async function starting() {
  await flow("the start screen picks the folder his words name after a pause, and Enter starts there", "empty", async (page, calls) => {
    let asks = 0;
    await page.route("**/api/projects/for*", (route) => { asks++; return route.continue(); });
    await box(page).fill("in weather-board, rename x to y");
    assert.equal(asks, 0, "not before he pauses");
    await folderButton(page, "weather-board").waitFor();
    assert.equal(asks, 1);
    await page.getByRole("heading", { name: /What should we do in weather-board/ }).waitFor();
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("in weather-board, rename x to y").waitFor();
    assert.deepEqual(sent(calls, "/api/sessions"), { projectId: "p2" });
    assert.equal(sent(calls, "/prompt").text, "in weather-board, rename x to y");
  });

  await flow("words that name none start in the open folder, even right after a match", "empty", async (page, calls) => {
    await box(page).fill("in weather-board, rename x to y");
    await folderButton(page, "weather-board").waitFor();
    await box(page).fill("what is 3% of 5,000");
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("what is 3% of 5,000").waitFor();
    assert.ok(!calls.some(([p]) => p.endsWith("/api/sessions")), "stays in the open folder");
    assert.equal(sent(calls, "/prompt").text, "what is 3% of 5,000");
  });

  await flow("a folder only in his notes is added when he sends", "empty", async (page, calls) => {
    await box(page).fill("Kairos: fix the login bug");
    await folderButton(page, "Kairos").waitFor();
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("Kairos: fix the login bug").waitFor();
    assert.deepEqual(sent(calls, "/api/projects"), { path: "/home/you/Work/kairos" });
    assert.equal(sent(calls, "/prompt").text, "Kairos: fix the login bug");
  });

  await flow("a folder he picked by hand stays", "empty", async (page, calls) => {
    await box(page).fill("in weather-board, rename x to y");
    await folderButton(page, "weather-board").waitFor();
    await folderButton(page, "weather-board").click();
    await page.getByRole("group", { name: "Folder" }).getByRole("button", { name: "invoice-desk" }).click();
    await folderButton(page, "invoice-desk").waitFor();
    await box(page).fill("weather-board: rename x to y");
    await page.waitForTimeout(450);
    await folderButton(page, "invoice-desk").waitFor();
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("weather-board: rename x to y").waitFor();
    assert.ok(!calls.some(([p]) => p.endsWith("/api/sessions")), "stays in the folder he picked");
    assert.equal(sent(calls, "/prompt").text, "weather-board: rename x to y");
  });

  await flow("Search starts a run in the project he names, wherever that stands in the list", "fix-verified", async (page, calls) => {
    const search = async (words) => {
      await page.getByRole("button", { name: /^Search/ }).click();
      await page.getByRole("combobox").fill(words);
    };
    await search("weather");
    await page.getByRole("option", { name: "New run in weather-board" }).click();
    await page.getByRole("heading", { name: /What should we do in weather-board/ }).waitFor();
    assert.deepEqual(sent(calls, "/api/sessions"), { projectId: "p2" });
    assert.equal(await focused(page), "Message");
    await search("new run in wea");
    await page.getByRole("option", { name: "New run in weather-board" }).waitFor();
    // A word that all of these lines share does not fill the list with them.
    await page.getByRole("combobox").fill("run");
    await page.getByRole("option", { name: "New run", exact: true }).or(page.getByRole("option", { name: /^New run Ctrl/ })).first().waitFor();
    assert.equal(await page.getByRole("option", { name: /^New run in / }).count(), 0);
  });

  await flow("with no project, words that name none start in a run of their own", "no-projects", async (page, calls) => {
    await page.getByRole("navigation").getByRole("button", { name: /No project/ }).waitFor();
    await page.getByRole("heading", { name: "What should we do?" }).waitFor();
    await box(page).fill("what is 3% of 5,000");
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("what is 3% of 5,000").waitFor();
    assert.ok(!calls.some(([p]) => p.endsWith("/api/sessions")), "no new run needed");
    assert.equal(sent(calls, "/prompt").text, "what is 3% of 5,000");
  });

  await flow("with nothing open, his first words make a run with no project", "fresh", async (page, calls) => {
    await page.getByRole("heading", { name: "What should we do?" }).waitFor();
    assert.ok(!calls.some(([p]) => p.endsWith("/api/sessions")), "no run before he sends");
    await box(page).fill("hello");
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("hello").waitFor();
    assert.deepEqual(sent(calls, "/api/sessions"), {});
    assert.equal(sent(calls, "/prompt").text, "hello");
    await page.getByRole("navigation").getByRole("button", { name: /No project/ }).waitFor();
  });

  await flow("a project without a run has the message box too, and his first words start one there", "fresh", async (page, calls) => {
    await page.evaluate(() => fetch("/api/projects", { method: "POST", body: JSON.stringify({ path: "/home/you/Work/weather-board" }) }));
    await page.reload();
    await folderButton(page, "weather-board").waitFor();
    await page.keyboard.type("fix the footer");
    assert.equal(await box(page).inputValue(), "fix the footer", "without a click");
    await page.reload();
    await page.waitForFunction(() => document.querySelector("textarea[aria-label=Message]")?.value === "fix the footer");
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("fix the footer").waitFor();
    assert.deepEqual(sent(calls, "/api/sessions"), { projectId: "p1" });
    assert.equal(sent(calls, "/prompt").text, "fix the footer");
  });

  await flow("when the last run is deleted he can go on talking", "fix-verified", async (page, calls) => {
    const ids = await page.evaluate(() => fetch("/api/state").then((r) => r.json()).then((s) => s.sessions.map((x) => x.id)));
    for (const id of ids) server.emit("session.removed", { id }, id);
    await folderButton(page, "invoice-desk").waitFor();
    await page.keyboard.type("weather-board: count Sunday as the last day");
    await folderButton(page, "weather-board").waitFor();
    await page.keyboard.press("Enter");
    await page.locator('[data-row="you"]').getByText("count Sunday as the last day").waitFor();
    assert.deepEqual(sent(calls, "/api/sessions"), { projectId: "p2" }, "in the folder his words name");
  });

  await flow("a waiting unused run that the start screen takes has the model he picked last", "empty", async (page, calls) => {
    await page.evaluate(() => fetch("/api/settings", { method: "POST", body: JSON.stringify({ model: { connection: "chatgpt", model: "gpt-6-sol", effort: "low" } }) }));
    server.emit("session.created", { session: { id: "e1", projectId: "p2", title: "Untitled run", status: "idle", createdAt: 1, updatedAt: 1, turns: 0, mode: "auto", connection: "chatgpt", model: "gpt-6-luna" } }, "e1");
    await page.reload();
    await box(page).fill("weather-board: count Sunday as the last day");
    await page.getByRole("button", { name: /weather-board/ }).first().waitFor();
    await page.waitForTimeout(700);
    await box(page).press("Enter");
    await page.waitForFunction(() => document.querySelector('[data-row="you"]'));
    assert.deepEqual(sent(calls, "/e1/model"), { connection: "chatgpt", model: "gpt-6-sol", effort: "low" });
    assert.equal(sent(calls, "/e1/prompt").text, "weather-board: count Sunday as the last day");
    assert.ok(calls.findIndex(([p]) => p.endsWith("/e1/model")) < calls.findIndex(([p]) => p.endsWith("/e1/prompt")), "the model first");
  });
}