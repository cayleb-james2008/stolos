// Dragging the edges with the mouse: every gap can be grabbed, nothing gets selected, and typing still works.
import assert from "node:assert/strict";
import { box, flow, panel } from "./flow-kit.mjs";

const handle = (page, name) => page.getByRole("separator", { name, exact: true });
const selected = (page) => page.evaluate(() => String(getSelection()));
const edge = async (page, sel, side) => {
  const b = await page.locator(sel).first().boundingBox();
  return Math.round(side === "left" ? b.x : side === "right" ? b.x + b.width : side === "top" ? b.y : b.y + b.height);
};
async function pull(page, [x, y], [dx, dy]) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 12 });
  await page.mouse.up();
}
/** The empty room he sees next to each edge: from what ends on one side to what begins on the other. */
const GAPS = {
  "Resize the run list": { part: ".column-left", from: [".run-scroll", "right"], to: ["main", "left"] },
  "Resize the drawer": { part: ".column-drawer", from: ['[aria-label="Conversation"]', "right"], to: [".column-drawer > section", "left"] },
  "Resize the side panel": { part: ".beside", from: [".column-drawer > section", "right"], to: ['.beside [role="tablist"]', "left"] },
};
/** What is under a strip, with the strip taken away: nothing he clicks and no scrollbar may be. */
const covered = (page, name) =>
  page.evaluate((name) => {
    const strip = document.querySelector('[role="separator"][aria-label="' + name + '"]');
    const at = strip.getBoundingClientRect();
    strip.style.display = "none";
    const found = new Set();
    for (let x = at.left + 0.5; x < at.right; x++)
      for (let y = at.top + 4; y < at.bottom; y += 6) {
        const el = document.elementFromPoint(x, y);
        const press = el?.closest("button, a, input, textarea, select, summary, [role=tab], [role=option]");
        if (press) found.add(press.getAttribute("aria-label") || press.textContent.slice(0, 30));
        for (let part = el; part; part = part.parentElement) {
          const box = part.getBoundingClientRect();
          const bar = part.offsetWidth - part.clientWidth - parseFloat(getComputedStyle(part).borderLeftWidth) - parseFloat(getComputedStyle(part).borderRightWidth);
          if (bar > 0 && part.scrollHeight > part.clientHeight && x >= box.right - bar && x < box.right) found.add("the scrollbar of " + (part.getAttribute("aria-label") || part.className.toString().slice(0, 30)));
        }
      }
    strip.style.display = "";
    return [...found];
  }, name);

async function gaps(page, names) {
  for (const name of names) {
    const { part, from, to } = GAPS[name];
    const [a, b] = [await edge(page, ...from), await edge(page, ...to)];
    assert.ok(b - a >= 4, name + " has no gap: " + a + " to " + b);
    for (const x of [a + 2, Math.round((a + b) / 2), b - 2]) {
      const what = name + ", pressed at " + x + " in the gap " + a + " to " + b;
      const width = await page.locator(part).boundingBox().then((r) => r.width);
      await box(page).click();
      // Toward the middle of the window, which every column has room to grow into.
      await pull(page, [x, 700], [name === "Resize the run list" ? 60 : -60, 300]);
      assert.equal(await selected(page), "", what + ": text is selected");
      assert.notEqual(await page.locator(part).boundingBox().then((r) => r.width), width, what + ": nothing moved");
      await page.keyboard.type("ok");
      assert.equal(await box(page).inputValue(), "ok", what + ": the keyboard left the message box");
      await box(page).fill("");
      await handle(page, name).dblclick();
    }
    assert.deepEqual(await covered(page, name), [], name + " lies on these");
  }
}

/** Both ways, on the strip itself. */
async function bothWays(page, name, by, down = false) {
  const grip = await handle(page, name).boundingBox();
  const at = [grip.x + grip.width / 2, grip.y + Math.min(grip.height / 2, 300)];
  for (const sign of [1, -1]) {
    const now = await handle(page, name).boundingBox();
    await pull(page, sign > 0 ? at : [now.x + now.width / 2, now.y + Math.min(now.height / 2, 300)], down ? [90, sign * by] : [sign * by, 200]);
    assert.equal(await selected(page), "", name + ", dragged " + (sign > 0 ? "one way" : "back") + ": text is selected");
  }
}

export async function drags() {
  const expected = /EventSource|Failed to load resource/;
  await flow("a press anywhere in the gap beside an edge drags it, selects nothing and leaves the keyboard where it was", "fix-verified", async (page) => {
    await page.setViewportSize({ width: 1700, height: 1390 });
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    // Drawn again first: the panel's button is looked for at once.
    await page.locator("textarea").waitFor();
    await page.getByRole("button", { name: /(Show|Hide) the side panel/ }).waitFor();
    await panel(page);
    await gaps(page, ["Resize the run list"]);
    await page.getByRole("button", { name: "Terminal", exact: true }).click();
    await page.waitForTimeout(400);
    await gaps(page, ["Resize the run list", "Resize the drawer", "Resize the side panel"]);
    // The panel alone: its edge is the chat's.
    await page.getByRole("button", { name: "Close drawer" }).click();
    GAPS["Resize the side panel"].from = ['[aria-label="Conversation"]', "right"];
    await gaps(page, ["Resize the side panel"]);
    GAPS["Resize the side panel"].from = [".column-drawer > section", "right"];
  }, { expected });

  await flow("no edge, dragged either way, leaves text selected", "fix-verified", async (page) => {
    await page.route("**/files/tree*", (r) => r.fulfill({ json: { dir: "", masked: false, truncated: false, entries: [{ name: "README.md", path: "README.md", kind: "file", masked: false, size: 9 }] } }));
    await page.route("**/files/read*", (r) => r.fulfill({ json: { path: "README.md", masked: false, binary: false, truncated: false, size: 9, content: "# Invoices\nmore words\n" } }));
    await page.setViewportSize({ width: 1700, height: 1390 });
    await panel(page);
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.getByRole("button", { name: "README.md" }).click();
    await page.getByText("# Invoices").waitFor();
    await bothWays(page, "Resize the run list", 60);
    await bothWays(page, "Resize the drawer", 220);
    await bothWays(page, "Resize the side panel", 100);
    await bothWays(page, "Resize the file list", 120, true);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("separator", { name: "Resize the Settings list" }).waitFor();
    await page.waitForTimeout(300);
    await bothWays(page, "Resize the Settings list", 60);
    await page.keyboard.press("Escape");
    // Narrower, the drawer and the panel lie over the page, each with an edge of its own.
    await page.getByRole("button", { name: "Close drawer" }).click();
    await page.setViewportSize({ width: 1100, height: 900 });
    await page.getByRole("button", { name: /Show the side panel/ }).click();
    await page.getByRole("dialog", { name: "Side panel" }).waitFor();
    await page.waitForTimeout(300);
    await bothWays(page, "Resize the side panel", 60);
    await page.getByRole("button", { name: "Close the side panel" }).click();
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.getByRole("dialog", { name: "Files drawer" }).waitFor();
    await page.waitForTimeout(300);
    await bothWays(page, "Resize the drawer", 60);
  }, { expected });
}