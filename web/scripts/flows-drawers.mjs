// Flows covering the keys for the side's tabs, start auto-routing/pickers, slash menu bounds and the swarm board.
import assert from "node:assert/strict";
import { box, flow, panel, sent, server, url } from "./flow-kit.mjs";

export async function drawersAndPanels() {
  await flow("the side stays shut until asked, and each key opens it on its tab and closes it again, as Ctrl+K does", "fix-verified", async (page) => {
    await page.route("**/files/tree*", (r) => r.fulfill({ json: { dir: "", masked: false, truncated: false, entries: [{ name: "src", path: "src", kind: "dir", masked: false }, { name: ".env", path: ".env", kind: "file", masked: true }, { name: "README.md", path: "README.md", kind: "file", masked: false, size: 64 }] } }));
    await page.route("**/files/read*", (r) => r.fulfill({ json: { path: "README.md", masked: false, binary: false, truncated: false, size: 64, content: "# Hello\n" } }));
    await page.route("**/terminal/stream", (r) => r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: 'event: ready\ndata: {"pid":42,"cwd":"/home/you/Work/invoice-desk","boxed":true}\n\nevent: output\ndata: {"stream":"stdout","data":"boxed-ok\\n"}\n\nevent: exit\ndata: {"code":0,"signal":null}\n\n' }));
    await page.route("**/git/status", (r) => r.fulfill({ json: { isRepo: true, branch: "main", ahead: 0, behind: 0, files: [] } }));
    await page.setViewportSize({ width: 1440, height: 900 });
    // An earlier flow may have left the side open for good.
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator("textarea").waitFor();
    const aside = page.getByRole("complementary");
    const on = (name) => page.getByRole("tabpanel", { name: new RegExp("^" + name) }).waitFor();
    assert.equal(await aside.count(), 0, "the side starts shut");
    await page.keyboard.press("Control+b");
    await on("Files");
    await page.getByRole("button", { name: "README.md" }).click();
    await page.getByText("# Hello").waitFor();
    await page.getByRole("button", { name: /\.env/ }).click();
    await page.getByText(/hidden to protect secrets/i).waitFor();
    await page.keyboard.press("Control+Backquote");
    await page.getByText("boxed-ok").waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Terminal command");
    await page.keyboard.press("Control+Shift+G");
    await on("Changes");
    await page.getByText("Nothing has changed since the last commit.").waitFor();
    await page.keyboard.press("Control+Shift+G");
    await aside.waitFor({ state: "detached" });
    for (const [line, name] of [["Open Files", "Files"], ["Open Terminal", "Terminal"], ["Open Preview", "Preview"], ["Open Changes", "Changes"]]) {
      await page.keyboard.press("Control+k");
      await page.getByRole("option", { name: line }).click();
      await on(name);
    }
    await page.keyboard.press("Control+k");
    await page.getByRole("option", { name: "Close Changes" }).click();
    await aside.waitFor({ state: "detached" });
    await page.keyboard.press("Control+Shift+P");
    await page.getByRole("option", { name: "Settings" }).waitFor();
    await page.keyboard.press("Escape");
  });

  await flow("zero-project start auto-routes via /api/projects/for and exposes Model/Mode pickers immediately", "fresh", async (page, calls) => {
    await page.getByRole("button", { name: /^Model:/ }).waitFor();
    await page.getByRole("button", { name: /^Mode:/ }).waitFor();
    await box(page).fill("Kairos: fix the login bug");
    await page.getByRole("heading", { name: /What should we do in Kairos/ }).waitFor();
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("Kairos: fix the login bug").waitFor();
    assert.deepEqual(sent(calls, "/api/projects"), { path: "/home/you/Work/kairos" });
    assert.equal(sent(calls, "/prompt").text, "Kairos: fix the login bug");
  });

  await flow("slash menu never clips above the viewport on short screens", "fresh", async (page) => {
    await page.setViewportSize({ width: 1100, height: 480 });
    await page.goto(url);
    await box(page).waitFor();
    await box(page).pressSequentially("/");
    const list = page.getByRole("listbox", { name: "Skills and commands" });
    await list.waitFor();
    const rect = await list.boundingBox();
    assert.ok(rect && rect.y >= 0 && rect.y + rect.height <= 480, "slash menu stays inside viewport: " + JSON.stringify(rect));
  });

  await flow("Fleet tab renders swarm board posts and the Memory tab shows what the run loaded", "fix-verified", async (page) => {
    server.emit("swarm.post", { seq: 99, at: Date.now(), agent: "verifier", role: "verifier", model: "opus", text: "Cold diff check passed." });
    await panel(page);
    await page.getByRole("tab", { name: /Fleet/ }).click();
    await page.getByText("Cold diff check passed.").waitFor();
    await page.getByRole("tab", { name: /Memory/ }).click();
    await page.getByRole("region", { name: "Loaded for this run" }).waitFor();
  });
}
