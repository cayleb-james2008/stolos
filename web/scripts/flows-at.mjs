// "@" in the message box: the project's files by name, as "/" lists commands.
import assert from "node:assert/strict";
import { box, flow, go, sent, server } from "./flow-kit.mjs";

export async function atFiles() {
  await flow("\"@\" lists the project's files by name, anywhere in the sentence, and puts the path in", "fix-verified", async (page, calls) => {
    const files = page.getByRole("listbox", { name: "Files" });
    const option = (name) => files.getByRole("option", { name: new RegExp("^" + name) });
    const value = () => box(page).inputValue();
    const type = (words) => page.keyboard.type(words, { delay: 5 });
    await page.locator("[data-row]").first().waitFor();
    await box(page).click();
    await type("look at @app");
    await option("app.ts").waitFor();
    assert.equal(await files.getByRole("option").first().innerText().then((t) => t.split("\n")[0]), "app.ts");
    await page.keyboard.press("Enter");
    await files.waitFor({ state: "detached" });
    await type("now");
    assert.equal(await value(), "look at src/app.ts now");
    assert.ok(!sent(calls, "/s1/prompt"), "Enter chose the file, it did not send");

    // In the middle of a sentence: arrows and Tab, and what he types next follows the path.
    await box(page).fill("compare  with the old one");
    await page.keyboard.press("Home");
    for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowRight");
    await type("@rou");
    await option("routes.ts").waitFor();
    await page.keyboard.press("Tab");
    await type("again ");
    assert.equal(await value(), "compare src/routes.ts again with the old one");

    await box(page).fill("");
    await type("@read");
    await option("README.md").click();
    assert.equal(await value(), "README.md ");
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Message");

    // Escape closes it and does not stop the work; a click elsewhere closes it too.
    server.emit("user.message", { text: "Work" });
    server.emit("turn.started", { turnId: "a1" });
    await page.getByRole("button", { name: "Stop" }).or(page.getByRole("button", { name: "Send" })).waitFor();
    await box(page).fill("");
    await type("@app");
    await option("app.ts").waitFor();
    await page.keyboard.press("Escape");
    await files.waitFor({ state: "detached" });
    assert.ok(!calls.some(([p]) => p.endsWith("/cancel")), "the work goes on");
    await type(".");
    await files.waitFor();
    await page.mouse.click(700, 200);
    await files.waitFor({ state: "detached" });
    server.emit("turn.ended", { turnId: "a1", stopReason: "end_turn" });

    // Not a file: an address, a version, a package, and words nothing matches. Enter sends them as they are.
    for (const words of ["write to me@app.dev", "use react@18", "npm i @types", "npm install -D @types/node", "the @types/node package", "@zzzz"]) {
      await box(page).fill("");
      await box(page).click();
      await type(words);
      await page.waitForTimeout(250);
      assert.equal(await files.count(), 0, words);
    }
    await page.keyboard.press("Enter");
    await page.waitForTimeout(200);
    assert.equal(sent(calls, "/s1/prompt").text, "@zzzz");
  });

  await flow("\"/\" still lists commands, \"@\" does not open in it, and Escape closes a list and nothing else", "fix-verified", async (page) => {
    await page.locator("[data-row]").first().waitFor();
    const drawer = page.getByRole("button", { name: /^Files/ }).first();
    await page.keyboard.press("Control+b");
    await box(page).click();
    for (const [words, name] of [["/ren", "Skills and commands"], ["@app", "Files"]]) {
      await box(page).fill("");
      await page.keyboard.type(words);
      await page.getByRole("listbox", { name }).waitFor();
      if (name !== "Files") assert.equal(await page.getByRole("listbox", { name: "Files" }).count(), 0);
      await page.keyboard.press("Escape");
      await page.getByRole("listbox", { name }).waitFor({ state: "detached" });
      await page.waitForTimeout(300);
      assert.equal(await drawer.getAttribute("aria-pressed"), "true", "the drawer stays: " + words);
    }
  });
}
