// He clicks somewhere in the window and dictates: his words are never lost, and never press what he clicked.
import assert from "node:assert/strict";
import { box, flow, go, sent, server } from "./flow-kit.mjs";

/** As a dictation program does it: one key after the other, wherever the cursor is. */
const say = (page, words) => page.keyboard.type(words, { delay: 5 });
const mode = (page) => page.getByRole("button", { name: /^Mode:/ });
const settings = (page) => page.getByRole("dialog", { name: "Settings" });
const menu = async (page, title) => {
  await page.getByRole("button", { name: new RegExp("^" + title) }).first().hover();
  await page.getByRole("button", { name: "Options for " + title }).click();
};
const emptyBox = async (page) => {
  await box(page).fill("");
};

export async function talking() {
  await flow("after any click his words go into the message box, spaces and all, and press nothing", "fix-verified", async (page, calls) => {
    await box(page).fill("First");
    const line = page.getByRole("button", { name: /Read 2 files/i });
    await line.click();
    assert.equal(await line.getAttribute("aria-expanded"), "true");
    await say(page, " then  this");
    assert.equal(await box(page).inputValue(), "First then  this", "at the end of what was there");
    assert.equal(await line.getAttribute("aria-expanded"), "true", "the space did not fold it again");
    for (const key of ["Backspace", "Enter"]) {
      await line.click();
      const open = await line.getAttribute("aria-expanded");
      await page.keyboard.press(key);
      assert.equal(await line.getAttribute("aria-expanded"), open);
    }
    assert.equal(await box(page).inputValue(), "First then  thi");
    assert.ok(!calls.some(([p]) => p.endsWith("/prompt")), "Enter after a click sends nothing");
    // The chat itself, clicked to scroll it, takes no words either.
    await page.getByRole("region", { name: "Conversation" }).click({ position: { x: 10, y: 10 } });
    await say(page, "s and that");
    assert.equal(await box(page).inputValue(), "First then  this and that");
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.evaluate(() => navigator.clipboard.writeText(", pasted"));
    await line.click();
    await page.keyboard.press("Control+v");
    assert.equal(await box(page).inputValue(), "First then  this and that, pasted");
    await emptyBox(page);
  });

  await flow("by keyboard, Space and Enter still press what he walked to", "fix-verified", async (page) => {
    const line = page.getByRole("button", { name: /Read 2 files/i });
    await line.click();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await page.waitForTimeout(100);
    assert.equal(await line.getAttribute("aria-expanded"), "false");
    await page.keyboard.press("Enter");
    assert.equal(await line.getAttribute("aria-expanded"), "true");
    assert.equal(await box(page).inputValue(), "");
  });

  await flow("a menu or dialog that closes leaves the keyboard in the message box", "fix-verified", async (page, calls) => {
    const there = async (how) => {
      await page.waitForTimeout(350);
      await say(page, "so it is ");
      assert.equal(await box(page).inputValue(), "so it is ", how);
      await emptyBox(page);
    };
    await mode(page).click();
    await page.getByRole("button", { name: /^Ask first/ }).click();
    await there("after a choice");
    assert.equal(await page.getByRole("button", { name: /^Auto/ }).count(), 0, "the menu did not open again");
    await mode(page).click();
    await page.keyboard.press("Escape");
    await there("after Escape on a menu");
    await page.getByRole("button", { name: "Settings" }).click();
    await settings(page).waitFor();
    await page.keyboard.press("Escape");
    await there("after Escape on Settings");
    assert.equal(await settings(page).count(), 0);
    await page.getByRole("button", { name: "Settings" }).click();
    await settings(page).getByRole("button", { name: "Close" }).click();
    await there("after the X");
    await menu(page, "Fix Sunday in the weekly report");
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    await there("after Cancel");
    assert.equal(await page.getByRole("textbox", { name: "Run title" }).count(), 0);
    assert.equal(calls.filter(([p]) => p.endsWith("/config")).length, 1);
  });

  await flow("he talks while a menu or a dialog with nothing to type into is open: it makes way", "fix-verified", async (page, calls) => {
    await mode(page).click();
    await say(page, "never mind that");
    assert.equal(await box(page).inputValue(), "never mind that");
    assert.ok(!calls.some(([p]) => p.endsWith("/config")));
    await emptyBox(page);
    await menu(page, "Fix Sunday in the weekly report");
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Cancel" }).waitFor();
    await say(page, " wait");
    assert.equal(await box(page).inputValue(), " wait");
    assert.equal(await page.locator("dialog[open]").count(), 0);
    assert.ok(!calls.some(([p]) => p.endsWith("/remove")));
    await emptyBox(page);
  });

  await flow("Rename has the cursor in it with the old name selected, and Enter keeps the new one", "fix-verified", async (page, calls) => {
    await menu(page, "Fix Sunday in the weekly report");
    await page.getByRole("button", { name: "Rename" }).click();
    await page.getByRole("textbox", { name: "Run title" }).waitFor();
    await page.waitForTimeout(300);
    await say(page, "Sunday at last");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(350);
    assert.equal(sent(calls, "/rename")?.title, "Sunday at last");
    await say(page, "and now");
    assert.equal(await box(page).inputValue(), "and now");
    await emptyBox(page);
  });

  await flow("a half-written message he comes back to goes on at its end", "big-job", async (page) => {
    await go(page, "Why the PDF is cut off");
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    await say(page, "first half");
    await go(page, "Add CSV export to reports");
    await page.getByRole("button", { name: "Stop" }).waitFor();
    await go(page, "Why the PDF is cut off");
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    await say(page, " second half");
    assert.equal(await box(page).inputValue(), "first half second half");
    await page.reload();
    await box(page).waitFor();
    await emptyBox(page);
  });

  await flow("what he sends while a question waits is the answer, the oldest first, and stands once, on the card", "question", async (page, calls) => {
    server.emit("ask", { id: "q2", kind: "question", from: "main", title: "And which colour?", options: [{ id: "Blue", label: "Blue", tone: "plain" }], freeText: true });
    await page.getByText("And which colour?").first().waitFor();
    for (const [words, id] of [["two columns please", "q1"], ["make it green", "q2"]]) {
      await box(page).fill(words);
      await box(page).press("Enter");
      await page.getByText("You answered " + words).waitFor();
      assert.deepEqual(calls.findLast(([p]) => p.endsWith("/answer"))[1], { id, choice: "reply", text: words });
      assert.equal(await page.getByText(words).count(), 1, "once, on the card");
      assert.equal(await box(page).inputValue(), "");
    }
    assert.ok(!calls.some(([p]) => /\/(steer|prompt)$/.test(p)));
    // With nothing left to answer, what he says is added to the work.
    await box(page).fill("and hurry");
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("and hurry").waitFor();
    assert.equal(sent(calls, "/steer").text, "and hurry");
  });

  await flow("a card that asks for his yes takes no words: they are added to the work", "ask-diff", async (page, calls) => {
    await page.getByRole("button", { name: "Stop" }).waitFor();
    await box(page).fill("and hurry");
    await box(page).press("Enter");
    await page.locator('[data-row="you"]').getByText("and hurry").waitFor();
    await page.waitForTimeout(200);
    assert.ok(!calls.some(([p]) => p.endsWith("/answer")));
    assert.equal(sent(calls, "/steer").text, "and hurry");
  });

  await flow("a run that finished while he was away has a dot until he opens it, and one with unsent words a pencil", "big-job", async (page, calls) => {
    const row = (title) => page.getByRole("navigation").locator("li", { hasText: title });
    const pdf = row("Why the PDF is cut off");
    await pdf.waitFor();
    assert.equal(await pdf.getByRole("img").count(), 0, "no mark to start with");
    server.emit("session.updated", { session: { id: "o1", projectId: "p1", unseen: true } }, "o1");
    await pdf.getByRole("img", { name: "Finished" }).waitFor();
    await page.reload();
    await pdf.getByRole("img", { name: "Finished" }).waitFor();
    await go(page, "Why the PDF is cut off");
    await pdf.getByRole("img", { name: "Finished" }).waitFor({ state: "detached" });
    for (let i = 0; i < 50 && !calls.some(([p]) => p === "/api/sessions/o1/seen"); i++) await page.waitForTimeout(20);
    assert.ok(calls.some(([p]) => p === "/api/sessions/o1/seen"), "the server is told");
    await say(page, "and the margins");
    assert.equal(await pdf.getByRole("img", { name: "Not sent yet" }).count(), 0, "he sees them in the box");
    await go(page, "Add CSV export to reports");
    await pdf.getByRole("img", { name: "Not sent yet" }).waitFor();
    await go(page, "Why the PDF is cut off");
    // The run's own box, with its words back in it, and not the one still on the screen from before.
    await page.waitForFunction(() => document.querySelector("textarea[aria-label=Message]")?.value === "and the margins");
    await box(page).fill("");
    await go(page, "Add CSV export to reports");
    await page.waitForTimeout(150);
    assert.equal(await pdf.getByRole("img", { name: "Not sent yet" }).count(), 0, "taken out, the pencil goes");
  });

  await flow("words he has not sent are still there when he closes the window and comes back", "big-job", async (page) => {
    const holds = (words) => page.waitForFunction((words) => document.querySelector("textarea[aria-label=Message]")?.value === words, words);
    const pdf = page.getByRole("navigation").locator("li", { hasText: "Why the PDF is cut off" });
    const opened = async (title) => {
      await go(page, title);
      await page.waitForFunction((title) => document.querySelector("main header")?.textContent.startsWith(title), title);
    };
    await opened("Why the PDF is cut off");
    await say(page, "and the margins");
    await opened("Add CSV export to reports");
    await say(page, "with a header line");
    await page.reload();
    await holds("with a header line");
    await pdf.getByRole("img", { name: "Not sent yet" }).waitFor();
    await box(page).press("Enter");
    await holds("");
    await page.reload();
    await pdf.getByRole("img", { name: "Not sent yet" }).waitFor();
    await holds("");
    await go(page, "Why the PDF is cut off");
    await holds("and the margins");
  });

  await flow("the run he has open is always in view, and the first time the list starts at its top", "fix-verified", async (page) => {
    const list = page.locator(".run-scroll");
    const inView = async (title) => {
      const row = await list.locator("li", { hasText: title }).boundingBox();
      const box = await list.boundingBox();
      return Boolean(row) && row.y >= box.y && row.y + row.height <= box.y + box.height;
    };
    const now = Date.now();
    for (let i = 1; i <= 24; i++) server.emit("session.created", { session: { id: "x" + i, projectId: i > 12 ? "p2" : "p1", title: "Older job " + i, status: "idle", createdAt: now - i * 1e6, updatedAt: now + (i === 24 ? 1e6 : -i * 1e6), turns: 1 } }, "x" + i);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.locator("[aria-current=true]").waitFor();
    await page.waitForTimeout(500);
    assert.equal(await list.evaluate((el) => el.scrollTop), 0, "at its top");
    const open = await page.locator("[aria-current=true]").innerText();
    assert.ok(await inView(open), open);
    // One far down, beyond the first six of its project, found by the search.
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill("Older job 22");
    await page.getByRole("option", { name: /Older job 22/ }).first().click();
    await page.waitForTimeout(900);
    assert.ok(await inView("Older job 22"));
    assert.equal(await page.locator("[aria-current=true]").innerText(), "Older job 22");
  });

  await flow("asking for a new run again and again leaves no heap of empty ones", "fix-verified", async (page, calls) => {
    const list = page.getByRole("navigation");
    const rows = (name) => list.locator("li", { hasText: name });
    const newRun = list.getByRole("button", { name: "New run", exact: true }).first();
    const made = () => calls.filter(([p]) => p === "/api/sessions").length;
    const unused = { projectId: "p1", title: "Untitled run", status: "idle", createdAt: 1, updatedAt: 1, turns: 0 };
    server.emit("session.created", { session: { id: "e1", ...unused } }, "e1");
    server.emit("session.created", { session: { id: "e2", ...unused } }, "e2");
    await rows("Why the PDF is cut off").waitFor();
    await page.waitForTimeout(300);
    assert.equal(await rows("New run").count(), 0, "the empty ones from before are not listed");
    for (let i = 0; i < 3; i++) await newRun.click();
    await rows("New run").waitFor();
    assert.equal(await rows("New run").count(), 1);
    assert.equal(made(), 0, "the empty one there is was opened");
    await say(page, "fix the footer");
    await go(page, "Why the PDF is cut off");
    await rows("fix the footer").waitFor();
    await rows("fix the footer").getByRole("img", { name: "Not sent yet" }).waitFor();
    assert.equal(await rows("New run").count(), 0);
    // The one with his words is not empty any more: a new run is another one, and it goes when he leaves it unused.
    await newRun.click();
    await rows("New run").waitFor();
    assert.equal(await box(page).inputValue(), "");
    await rows("fix the footer").waitFor();
    await go(page, "Why the PDF is cut off");
    await page.waitForFunction(() => ![...document.querySelectorAll("nav li")].some((li) => li.textContent.startsWith("New run")));
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill("New run");
    await page.waitForTimeout(300);
    // "New run in invoice-desk" starts one; an empty run would stand there as "New run", then its project.
    assert.equal(await page.getByRole("option", { name: /^New run(?! in ).*invoice-desk/ }).count(), 0, "nor does the search know them");
    await page.keyboard.press("Escape");
    await go(page, "fix the footer");
    await page.waitForFunction(() => document.querySelector("textarea").value === "fix the footer");
  });

  await flow("a click on the greyed Send, on Stop or on nothing leaves what he says in the box", "fix-verified", async (page) => {
    const press = async (target) => {
      const at = await target.boundingBox();
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    };
    const said = async (where, words) => {
      await say(page, words);
      const got = await box(page).inputValue();
      assert.equal(got, words, where);
      await box(page).fill("");
    };
    await page.locator("[data-row]").first().waitFor();
    // From nowhere: the keyboard is on the page itself.
    await page.evaluate(() => document.activeElement.blur());
    await press(page.getByRole("button", { name: "Send" }));
    await said("greyed send", " and the footer");
    await box(page).click();
    await press(page.getByRole("button", { name: "Send" }));
    await said("greyed send from box", " and the footer");
    await page.mouse.click(300, 870);
    await said("empty spot in the list", " and the footer");
    await press(page.locator("[data-row]").first());
    await said("empty spot in the chat", " and the footer");
    server.emit("user.message", { text: "Work" });
    server.emit("turn.started", { turnId: "h1" });
    const stop = page.getByRole("button", { name: "Stop" });
    await stop.waitFor();
    await page.route("**/cancel", async (route) => {
      await route.fulfill({ json: { ok: true } });
      setTimeout(() => server.emit("turn.ended", { turnId: "h1", stopReason: "cancelled" }), 60);
    });
    await press(stop);
    await said("stop at once", " and the footer");
    server.emit("turn.started", { turnId: "h2" });
    await stop.waitFor();
    await press(stop);
    await page.getByRole("button", { name: "Stop", exact: true }).waitFor({ state: "detached" });
    await page.waitForTimeout(300);
    await said("stop, later", " and the footer");
  });
}
