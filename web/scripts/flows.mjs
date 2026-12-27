// Uses the built app as a person would, against the fixture server, and times a very long run.
//   node scripts/flows.mjs
import assert from "node:assert/strict";
import { box, done, flow, focused, panel, sent, server, url } from "./flow-kit.mjs";
import { feel } from "./flows-feel.mjs";
import { sending } from "./flows-send.mjs";
import { starting } from "./flows-start.mjs";

try {
  await sending();
  await feel();
  await starting();

  await flow("send with Enter, keep the cursor, then steer and stop", "fix-verified", async (page, calls) => {
    assert.equal(await focused(page), "Message");
    await box(page).fill("Add a second test");
    await box(page).press("Enter");
    await page.getByRole("button", { name: "Stop" }).waitFor();
    assert.equal(sent(calls, "/prompt").text, "Add a second test");
    assert.equal(await box(page).inputValue(), "");
    assert.equal(await focused(page), "Message");
    await box(page).fill("Use March as the example");
    await box(page).press("Enter");
    await page.getByText("Use March as the example").first().waitFor();
    assert.equal(sent(calls, "/steer").text, "Use March as the example");
    await page.getByRole("button", { name: "Stop" }).click();
    await page.getByRole("button", { name: "Send" }).waitFor();
    assert.ok(calls.some(([p]) => p.endsWith("/cancel")));
  });

  await flow("answering in the side panel settles the card in the chat", "ask-diff", async (page, calls) => {
    await panel(page);
    const side = page.getByRole("complementary");
    await side.getByRole("button", { name: "Keep it" }).click();
    await page.getByText(/You answered/).waitFor();
    assert.deepEqual(sent(calls, "/answer"), { id: "q2", choice: "no" });
    assert.equal(await page.getByRole("button", { name: "Keep it" }).count(), 0);
  });

  await flow("paste a picture and send it", "fix-verified", async (page, calls) => {
    await box(page).evaluate((el) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array([137, 80, 78, 71])], "shot.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await page.getByRole("button", { name: "Remove shot.png" }).waitFor();
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByRole("button", { name: "Stop" }).waitFor();
    assert.equal(sent(calls, "/prompt").images[0].mimeType, "image/png");
  });

  await flow("a choice drawn in a reply becomes the next message", "shown", async (page, calls) => {
    await box(page).fill("half a thought");
    await page.getByRole("button", { name: /^Read only the last 30 days, recommended/ }).click();
    await page.getByRole("button", { name: /^Chosen: Read only the last 30 days/ }).waitFor();
    assert.equal(sent(calls, "/prompt").text, "Read only the last 30 days");
    assert.equal(await box(page).inputValue(), "half a thought");
    assert.ok(await page.getByRole("button", { name: /^Keep a ready-made copy/ }).isDisabled());
  });

  await flow("a click on a local address opens the server in the box, or says that it is gone", "fix-verified", async (page, calls) => {
    server.emit("message.delta", { role: "agent", messageId: "live", text: "It runs at http://localhost:5199/index.html, and `http://localhost:4000` was the old one." });
    const opening = page.waitForEvent("popup");
    await page.getByRole("link", { name: "http://localhost:5199/index.html" }).click();
    const shown = await opening;
    await shown.locator("textarea").waitFor();
    assert.equal(shown.url(), "http://localhost:" + new URL(url).port + "/index.html");
    assert.deepEqual(sent(calls, "/open-port"), { port: 5199 });
    await shown.close();
    await page.getByRole("link", { name: "http://localhost:4000" }).click();
    await page.getByText("nothing answers at localhost:4000 now. Ask for the server to be started again.").waitFor();
  });

  await flow("a question with pictures is answered by a click", "question", async (page, calls) => {
    await page.getByRole("button", { name: "Open Two columns large" }).click();
    await page.keyboard.press("ArrowRight");
    await page.getByRole("dialog", { name: "One column" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Two columns, recommended/ }).click();
    await page.getByText(/You answered/).waitFor();
    assert.deepEqual(sent(calls, "/answer"), { id: "q1", choice: "Two columns" });
  });

  await flow("a long picture list shows every one", "many-images", async (page) => {
    await page.getByRole("button", { name: "Open Card 17 large" }).waitFor();
    assert.equal(await page.getByRole("button", { name: /^Open Card \d+ large$/ }).count(), 17);
  });

  await flow("a picture list over 60 shows a way to open the rest", "too-many-images", async (page) => {
    await page.getByRole("button", { name: "Show 10 more pictures" }).waitFor();
    assert.equal(await page.getByRole("button", { name: /^Open Card \d+ large$/ }).count(), 60);
    await page.getByRole("button", { name: "Show 10 more pictures" }).click();
    await page.getByRole("button", { name: "Open Card 70 large" }).waitFor();
    assert.equal(await page.getByRole("button", { name: /^Open Card \d+ large$/ }).count(), 70);
  });

  await flow("a picture a tool sent stands small in the work line and opens large", "tool-picture", async (page) => {
    const thumb = page.getByRole("button", { name: "Open tool picture 1 large" });
    await thumb.waitFor();
    await page.waitForFunction(() => document.querySelector('img[alt="Tool picture"]')?.naturalWidth === 1);
    await thumb.click();
    await page.getByRole("dialog", { name: "Tool picture" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Tool picture" }).waitFor({ state: "detached" });
  });

  await flow("the panel comes with a crew and stays closed once closed", "big-job", async (page) => {
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole("complementary").waitFor();
    await page.getByRole("button", { name: "Hide the side panel" }).click();
    await page.getByRole("complementary").waitFor({ state: "detached" });
    await page.getByRole("region", { name: "Fleet", exact: true }).getByRole("button", { name: /Mara/ }).click();
    await page.getByRole("button", { name: "Message Mara" }).click();
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Message");
    assert.equal(await box(page).inputValue(), "to Mara: ");
  });

  await flow("tabs by keyboard", "fix-verified", async (page) => {
    await panel(page);
    await page.getByRole("tab", { name: "Fleet" }).focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.getByRole("tab", { name: "Changes" }).getAttribute("aria-selected"), "true");
    await page.keyboard.press("End");
    await page.getByText("Loaded for this run", { exact: true }).waitFor();
  });

  await flow("keep a line for every agent, and pick another effort and mode", "fix-verified", async (page, calls) => {
    await panel(page);
    await page.getByRole("tab", { name: /Memory/ }).click();
    await page.getByText("Project note, ~/Work/vault/projects/harbor.md").waitFor();
    await page.getByRole("button", { name: "Keep for every agent" }).click();
    await page.getByText("Every agent starts with this now.").waitFor();
    await page.getByRole("button", { name: /^Effort:/ }).click();
    await page.getByRole("button", { name: "Low", exact: true }).click();
    await page.getByRole("button", { name: /^Mode:/ }).click();
    await page.getByRole("button", { name: /^Ask first/ }).click();
    await page.waitForTimeout(200);
    assert.deepEqual(sent(calls, "/keep"), { note: "Run the date tests with TZ=UTC or they fail at night." });
    assert.equal(sent(calls, "/model").effort, "low");
    assert.deepEqual(sent(calls, "/config"), { configId: "mode", value: "ask" });
  });

  await flow("a project note's next point fills the box and sends nothing", "next-note", async (page, calls) => {
    await page.getByRole("list", { name: "Ways to begin" }).waitFor();
    const buttons = page.getByRole("list", { name: "Ways to begin" }).getByRole("button");
    // Shown as plain words, written into the box as it stands in the note.
    await page.getByRole("button", { name: "Next Add invoice totals, see the plan" }).waitFor();
    assert.equal(await buttons.count(), 3);
    await page.getByRole("button", { name: /Add invoice totals/ }).click();
    assert.equal(await box(page).inputValue(), "**Add** invoice totals, see [the plan](docs/plan.md)");
    await page.waitForTimeout(150);
    assert.ok(!calls.some(([p]) => p.endsWith("/prompt")));
  });

  await flow("a run from before 0.11 does not claim that nothing changed", "old-log", async (page) => {
    await panel(page);
    await page.getByRole("tab", { name: /Changes/ }).click();
    await page.getByText("This run is from before version 0.11. Its changes are not listed here.").waitFor();
  });

  await flow("the used-up plan opens the model picker", "plan-used-up", async (page, calls) => {
    await page.getByRole("button", { name: "Pick another model" }).click();
    await page.getByRole("textbox", { name: "Search models" }).fill("sol");
    await page.getByRole("button", { name: "GPT-6 Sol" }).click();
    await page.waitForTimeout(200);
    assert.equal(sent(calls, "/model").connection, "chatgpt");
  });

  await flow("rename and delete from the run menu, Escape closes a dialog", "fix-verified", async (page, calls) => {
    // The row's menu shows itself on hover, as it does for him.
    const menu = async () => {
      await page.getByRole("button", { name: /^Fix Sunday in the weekly report/ }).first().hover();
      await page.getByRole("button", { name: "Options for Fix Sunday in the weekly report" }).click();
    };
    await menu();
    await page.getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Run title" }).fill("Sunday");
    await page.keyboard.press("Enter");
    await menu();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    assert.equal(sent(calls, "/rename").title, "Sunday");
    assert.ok(!calls.some(([p]) => p.endsWith("/remove")));
  });

  await flow("a very long run: earlier pieces and streaming", "long-run", async (page) => {
    const rows = () => page.locator("[data-row]").count();
    await page.locator("[data-row]").first().waitFor();
    const before = await rows();
    assert.ok(before <= 120, "rows drawn: " + before);
    await page.getByRole("region", { name: "Conversation" }).evaluate((el) => (el.scrollTop = 0));
    await page.getByRole("button", { name: "Show earlier" }).click();
    await page.waitForTimeout(300);
    assert.ok((await rows()) > before);
    server.emit("message.delta", { role: "agent", messageId: "live", text: "Streaming arrives" });
    await page.getByText("Streaming arrives").waitFor();
    return before + " rows drawn at first";
  });

  // How long a run with 5,000 events takes to open: from the click to its last row on screen.
  await flow("a learned rule: use it everywhere, forget it, and switch practising off", "learned", async (page, calls) => {
    await page.getByRole("tab", { name: /Memory/ }).click().catch(async () => { await panel(page); await page.getByRole("tab", { name: /Memory/ }).click(); });
    const card = page.getByRole("region", { name: "Learned from your corrections" });
    await card.getByText("Right 2 of 3 times with it, 0 of 2 without it.").waitFor();
    await card.getByText("Dropped: Tried again on the new model: it no longer helped.").waitFor();
    await card.getByText("Practised “Why the PDF is cut off”: no lesson kept.").waitFor();
    await card.getByRole("button", { name: "Use in every project" }).click();
    await card.getByText("Holds in every project.").waitFor();
    await card.getByRole("button", { name: /^Forget: Dates/ }).click();
    await card.getByText(/^Dates people read/).waitFor({ state: "detached" });
    assert.deepEqual(calls.map(([p]) => p).filter((p) => p.includes("learned")), ["/api/learned/rule2/everywhere", "/api/learned/rule1/forget"]);
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("switch", { name: /Practise what I had to correct/ }).click();
    assert.deepEqual(sent(calls, "/settings"), { practice: false });
    await page.getByRole("switch", { name: /Practise/, checked: false }).waitFor();
  });

  await flow("a wide table fades the hidden side, and the fade goes at the end", "fix-verified", async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url);
    await page.locator("textarea").waitFor();
    const table = JSON.stringify({
      piece: "table",
      title: "Invoices",
      columns: ["Invoice", "Date", "Customer", "Status", "Days", "Amount", "Owner", "Note"],
      rows: [["1042", "2026-12-01", "Harbor Studio", "Open", "12", "$1,240.00", "Mara", "Waiting on approval"], ["1043", "2026-12-04", "North Pier", "Paid", "8", "$860.00", "Lee", "Sent today"]],
    });
    server.emit("message.delta", { role: "agent", messageId: "m1", text: "Here is the table.\n\n```ui\n" + table + "\n```" });
    const region = page.getByRole("region", { name: "Invoices, scrolls sideways" });
    await region.waitFor();
    await page.waitForFunction(() => document.querySelector('[aria-label="Invoices, scrolls sideways"]')?.getAttribute("data-fade") === "right");
    const faded = await region.evaluate((el) => getComputedStyle(el).maskImage);
    assert.notEqual(faded, "none");
    await region.evaluate((el) => (el.scrollLeft = el.scrollWidth));
    await page.waitForFunction(() => document.querySelector('[aria-label="Invoices, scrolls sideways"]')?.getAttribute("data-fade") === "left");
    const atEnd = await region.evaluate((el) => getComputedStyle(el).maskImage);
    assert.ok(!atEnd.includes("calc(100% - 32px)"), "the right fade is gone at the end: " + atEnd);
    await region.evaluate((el) => (el.scrollLeft = 0));
    await page.waitForFunction(() => document.querySelector('[aria-label="Invoices, scrolls sideways"]')?.getAttribute("data-fade") === "right");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => {
      const el = document.querySelector('[aria-label="Invoices, scrolls sideways"]');
      return el && el.getAttribute("data-fade") === "none";
    });
    assert.equal(await region.evaluate((el) => getComputedStyle(el).maskImage), "none");
  });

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

  await flow("opening 5,000 events takes under 300 ms", "long-run", async (page) => {
    const times = [];
    for (let i = 0; i < 5; i++) {
      await page.getByRole("button", { name: /^Why the PDF/ }).click();
      await page.getByText(/What should we do in/).waitFor();
      times.push(await page.evaluate(() => new Promise((resolve) => {
        const start = performance.now();
        [...document.querySelectorAll("nav button")].find((b) => b.textContent.startsWith("A very long run")).click();
        const look = () => (document.querySelector("[data-row]") ? requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - start))) : requestAnimationFrame(look));
        look();
      })));
    }
    const median = times.sort((a, b) => a - b)[2];
    assert.ok(median < 300, "median " + median.toFixed(0) + " ms");
    return "median " + median.toFixed(0) + " ms of " + times.map((t) => t.toFixed(0)).join(", ");
  });
} finally {
  if (!(await done())) process.exitCode = 1;
}
