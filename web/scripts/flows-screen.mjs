// His three complaints about 0.15.0, as checks: no line round a panel, every column can be dragged, and the model
// and its thinking level change in a few moves.
import assert from "node:assert/strict";
import { box, flow, focused, panel, sent } from "./flow-kit.mjs";

/** What could draw a line round every element that covers more than a quarter of the window. */
const lines = (page) =>
  page.evaluate(() => {
    const found = [];
    for (const el of document.querySelectorAll("body, body *")) {
      const r = el.getBoundingClientRect();
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      if (w <= 0 || h <= 0 || w * h <= (innerWidth * innerHeight) / 4) continue;
      const c = getComputedStyle(el);
      el.__n ??= window.__count = (window.__count ?? 0) + 1;
      found.push({
        n: el.__n,
        what: el.tagName + " " + (el.getAttribute("aria-label") ?? el.className),
        outline: c.outlineStyle === "none" || c.outlineWidth === "0px" ? "" : c.outline,
        frame: [c.boxShadow, c.borderTop, c.borderRight, c.borderBottom, c.borderLeft].join(" / "),
      });
    }
    return found;
  });

/** Clicks `count` empty places inside `part`, each followed by a key as when he scrolls or copies. */
async function clickAround(page, part, count, gained) {
  await page.waitForTimeout(400);
  const before = new Map((await lines(page)).map((e) => [e.n, e]));
  const places = await part.evaluate((el, count) => {
    const r = el.getBoundingClientRect();
    const out = [];
    for (let row = 0; row < 12 && out.length < count; row++) {
      for (let col = 0; col < 7 && out.length < count; col++) {
        const x = r.left + 14 + ((col * 3) % 7) * ((r.width - 28) / 6);
        const y = r.top + 14 + row * ((r.height - 28) / 11);
        const at = document.elementFromPoint(x, y);
        if (at && el.contains(at) && !at.closest("button, a, input, textarea, select, summary, label, [role=separator], [role=option]")) out.push([x, y]);
      }
    }
    return out;
  }, count);
  assert.equal(places.length, count, "not enough empty places");
  for (const [i, [x, y]] of places.entries()) {
    await page.mouse.click(x, y);
    await page.keyboard.press(["Shift", "PageDown", "ArrowDown"][i % 3]);
    for (const e of await lines(page)) {
      const was = before.get(e.n);
      if ((e.outline && e.outline !== was?.outline) || (was && e.frame !== was.frame)) gained.add(e.what);
    }
  }
}

/** Drags a handle so its column grows by 80 px, and returns the column's size before and after. */
async function drag(page, name, grow) {
  const handle = page.getByRole("separator", { name, exact: true });
  assert.ok(await handle.count(), "there is no handle: " + name);
  const side = await handle.getAttribute("data-edge");
  const size = async () => Math.round((await handle.locator("..").boundingBox())[side === "bottom" ? "height" : "width"]);
  await page.waitForTimeout(300);
  const before = await size();
  const at = await handle.boundingBox();
  assert.ok(Math.min(at.width, at.height) >= 8, name + " is too thin to grab");
  const x = at.x + at.width / 2;
  const y = at.y + at.height / 2;
  const by = (side === "left" ? -80 : 80) * (grow ?? 1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (side === "bottom" ? 0 : by), y + (side === "bottom" ? by : 0), { steps: 8 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => String(getSelection())), "", "dragging selected text");
  return { handle, size, before, after: await size() };
}

export async function screen() {
  await flow("clicking around never draws a line round a page, a panel or a list", "big-job", async (page) => {
    const gained = new Set();
    await panel(page);
    await clickAround(page, page.getByRole("main"), 20, gained);
    await page.getByRole("button", { name: "Settings" }).click();
    await clickAround(page, page.getByRole("dialog", { name: "Settings" }), 20, gained);
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("dialog", { name: "Settings" }).waitFor({ state: "detached" }).catch(() => {});
    // Narrower, a drawer is a sheet over the chat.
    await page.setViewportSize({ width: 1200, height: 800 });
    for (const name of ["Files", "Terminal", "Preview", "Git"]) {
      if (name === "Files") await page.getByRole("button", { name, exact: true }).click();
      else await page.getByRole("tab", { name, exact: true }).click();
      await clickAround(page, page.getByRole("dialog", { name: name + " drawer" }), 5, gained);
    }
    assert.deepEqual([...gained], []);
    return "60 places";
  }, { expected: /EventSource|Failed to load resource/ });

  await flow("every column is dragged by 80 px, keeps that width after a reload, and never hides the chat", "ask-diff", async (page) => {
    await page.route("**/files/tree*", (r) => r.fulfill({ json: { entries: [{ name: "README.md", path: "README.md", kind: "file" }] } }));
    await page.route("**/files/read*", (r) => r.fulfill({ json: { path: "README.md", masked: false, binary: false, truncated: false, size: 4, content: "one\n" } }));
    await page.evaluate(() => localStorage.clear());
    const settings = () => page.getByRole("button", { name: "Settings" }).click();
    const files = async () => {
      await page.getByRole("button", { name: "Files", exact: true }).click();
      await page.getByRole("button", { name: "README.md" }).click();
    };
    const columns = [
      { name: "Resize the run list", width: 1920, open: async () => {} },
      { name: "Resize the side panel", width: 1920, open: () => panel(page) },
      { name: "Resize the drawer", width: 1920, open: files },
      { name: "Resize the file list", width: 1920, open: files },
      { name: "Resize Settings", width: 1920, open: settings },
      { name: "Resize the Settings list", width: 1920, open: settings },
      { name: "Resize the drawer", width: 1200, open: files },
      { name: "Resize the side panel", width: 900, open: () => page.getByRole("button", { name: /Show the side panel/ }).click() },
    ];
    for (const { name, width, open } of columns) {
      await page.setViewportSize({ width, height: 900 });
      await page.reload();
      await box(page).waitFor();
      await open();
      const { handle, size, before, after } = await drag(page, name);
      assert.ok(Math.abs(after - before - 80) <= 1, name + " went from " + before + " to " + after);
      await page.reload();
      await box(page).waitFor();
      await open();
      await page.waitForTimeout(300);
      assert.ok(Math.abs((await size()) - after) <= 1, name + " was not remembered: " + (await size()) + " for " + after);
      await handle.focus();
      await page.keyboard.press((await handle.getAttribute("data-edge")) === "bottom" ? "ArrowUp" : (await handle.getAttribute("data-edge")) === "left" ? "ArrowRight" : "ArrowLeft");
      assert.ok(Math.abs((await size()) - (after - 16)) <= 1, name + " does not answer the arrow keys");
      await handle.dblclick();
      assert.ok(Math.abs((await size()) - before) <= 1, name + " does not go back on a double click");
    }
    // Both columns pulled as far as they go, then the window made small: the chat keeps its room.
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.reload();
    await files();
    await panel(page);
    for (const name of ["Resize the run list", "Resize the side panel", "Resize the drawer"]) {
      await page.getByRole("separator", { name, exact: true }).focus();
      await page.keyboard.press("End");
    }
    for (const width of [1920, 1500, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(300);
      assert.ok((await page.getByRole("main").boundingBox()).width >= 419, "the chat is squeezed at " + width);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    }
    // A phone has no room for two columns: Settings is one page there.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await box(page).waitFor();
    await page.getByRole("button", { name: "Projects and runs" }).click();
    await settings();
    assert.equal(await page.getByRole("navigation", { name: "Parts of Settings" }).count(), 0, "the Settings list crowds a phone");
    await page.evaluate(() => localStorage.clear());
    return "8 handles";
  });

  await flow("model and thinking change by keyboard alone, in four keys", "fix-verified", async (page, calls) => {
    await page.evaluate(() => localStorage.clear());
    for (const key of ["Control+'", "ArrowDown", "ArrowRight", "Enter"]) await page.keyboard.press(key);
    await page.waitForTimeout(200);
    assert.deepEqual(sent(calls, "/model"), { connection: "chatgpt", model: "gpt-6-sol", effort: "xhigh" });
    assert.equal(await focused(page), "Message");
    await page.getByRole("button", { name: "Model: GPT-6 Sol, thinking Extra high" }).waitFor();
    // What he used is at the top the next time, and Escape hands the cursor back.
    await page.keyboard.press("Control+'");
    await page.getByRole("group", { name: "Recent" }).getByRole("option", { name: /GPT-6 Sol/ }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await focused(page), "Message");
    await page.evaluate(() => localStorage.clear());
  });

  await flow("by mouse in three clicks, in a box that stays inside a short window and does not jump", "fix-verified", async (page, calls) => {
    await page.setViewportSize({ width: 1280, height: 640 });
    await page.getByRole("button", { name: /^Model:/ }).click();
    const picker = page.locator("#model-menu");
    const search = page.getByLabel("Search models");
    assert.ok(await search.evaluate((el) => el === document.activeElement));
    await page.waitForTimeout(300);
    const shown = await picker.boundingBox();
    assert.ok(shown.x >= 0 && shown.y >= 0 && shown.x + shown.width <= 1280 && shown.y + shown.height <= 640, "the picker reaches out of the window: " + JSON.stringify(shown));
    await search.fill("sol");
    assert.deepEqual(await picker.boundingBox(), shown, "the picker jumps as he types");
    await search.fill("");
    await page.getByRole("radio", { name: "Medium" }).click();
    await page.getByRole("option", { name: /GPT-6 Sol/ }).click();
    await page.waitForTimeout(200);
    const last = calls.filter(([p]) => p.endsWith("/model")).at(-1)[1];
    assert.deepEqual(last, { connection: "chatgpt", model: "gpt-6-sol", effort: "medium" });
    await picker.waitFor({ state: "hidden" });
    await page.evaluate(() => localStorage.clear());
  });
}
