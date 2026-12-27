// Flows covering progressive-disclosure IDE drawers, start auto-routing/pickers, slash menu bounds, Hindsight & swarm board.
import assert from "node:assert/strict";
import { box, flow, panel, sent, server, url } from "./flow-kit.mjs";

export async function drawersAndPanels() {
  await flow("progressive-disclosure drawers stay closed by default, toggle by shortcuts, and Escape closes them", "fix-verified", async (page) => {
    await page.route("**/files/tree*", (r) => r.fulfill({ json: { dir: "", masked: false, truncated: false, entries: [{ name: "src", path: "src", kind: "dir", masked: false }, { name: ".env", path: ".env", kind: "file", masked: true }, { name: "README.md", path: "README.md", kind: "file", masked: false, size: 64 }] } }));
    await page.route("**/files/read*", (r) => r.fulfill({ json: { path: "README.md", masked: false, binary: false, truncated: false, size: 64, content: "# Hello\n" } }));
    await page.route("**/terminal/stream", (r) => r.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: 'event: ready\ndata: {"pid":42,"cwd":"/home/you/Work/invoice-desk","boxed":true}\n\nevent: output\ndata: {"stream":"stdout","data":"boxed-ok\\n"}\n\nevent: exit\ndata: {"code":0,"signal":null}\n\n' }));
    await page.route("**/git/status", (r) => r.fulfill({ json: { isRepo: true, branch: "main", ahead: 0, behind: 0, files: [], worktree: null } }));
    assert.equal(await page.getByRole("region", { name: /drawer$/ }).count(), 0, "drawers start closed");
    await page.keyboard.press("Control+b");
    await page.getByRole("button", { name: "README.md" }).click();
    await page.getByText("# Hello").waitFor();
    await page.getByRole("button", { name: /\.env/ }).click();
    await page.getByText(/hidden to protect secrets/i).waitFor();
    await page.keyboard.press("Control+Backquote");
    await page.getByText("boxed-ok").waitFor();
    await page.keyboard.press("Control+Shift+G");
    await page.getByText("Working tree is clean.").waitFor();
    assert.ok(await page.getByRole("button", { name: "Merge" }).isDisabled());
    await page.keyboard.press("Escape");
    await page.getByRole("region", { name: /drawer$/ }).waitFor({ state: "detached" });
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

  await flow("Memory tab supports live Hindsight recall search and Fleet tab renders swarm board posts", "fix-verified", async (page) => {
    await page.route("**/api/memory/hindsight*", (r) => r.fulfill({ json: { facts: [{ text: "Keep source files under 300 lines.", type: "rule", source: "vault" }] } }));
    server.emit("swarm.post", { seq: 99, at: Date.now(), agent: "verifier", role: "verifier", model: "opus", text: "Cold diff check passed." });
    await panel(page);
    await page.getByRole("tab", { name: /Fleet/ }).click();
    await page.getByText("Cold diff check passed.").waitFor();
    await page.getByRole("tab", { name: /Memory/ }).click();
    const recall = page.getByRole("region", { name: "Long-term recall" });
    await recall.getByRole("textbox", { name: "Search long-term memory" }).fill("300 lines");
    await recall.getByRole("button", { name: "Search", exact: true }).click();
    await recall.getByText("Keep source files under 300 lines.").waitFor();
  });
}
