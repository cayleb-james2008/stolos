// One entry per picture: which fixture, and what to do before taking it.
const panel = async (page) => {
  const show = page.getByRole("button", { name: /Show the side panel/ });
  await page.locator("textarea").waitFor();
  if (await show.isVisible()) await show.click();
};
const tab = (name) => async (page, ctx) => {
  await panel(page, ctx);
  await page.getByRole("tab", { name }).click();
};

export const SCENES = [
  { name: "01-empty", fixture: "empty" },
  { name: "02-verified", fixture: "fix-verified" },
  { name: "03-verified-open", fixture: "fix-verified", act: async (page) => {
    await page.getByRole("button", { name: /^Changed 2 files/ }).click();
    await page.getByRole("button", { name: "Changed dates.ts" }).click();
    await page.getByRole("button", { name: /^Show output of/ }).click();
    await page.getByText(/^Run by Stolos/).scrollIntoViewIfNeeded();
  } },
  { name: "04-big-job", fixture: "big-job" },
  { name: "05-big-job-panel", fixture: "big-job", sizes: ["mid", "phone"], act: panel },
  { name: "06-team-helper", fixture: "big-job", act: async (page, ctx) => {
    await page.getByRole("region", { name: "Fleet", exact: true }).getByRole("button", { name: /Mara/ }).click();
    await page.getByRole("tab", { name: /Fleet/ }).waitFor();
    await page.getByText("Editing csv.ts").first().waitFor();
  } },
  { name: "07-memory", fixture: "fix-verified", act: tab(/Memory/) },
  { name: "34-learned", fixture: "learned", act: tab(/Memory/) },
  { name: "35-drawer-practising", fixture: "learned", sizes: ["phone"], act: async (page) => {
    await page.getByRole("button", { name: "Projects and runs" }).click();
  } },
  { name: "08-outside-ask", fixture: "outside-ask" },
  { name: "09-outside-ask-panel", fixture: "outside-ask", sizes: ["mid", "phone"], act: panel },
  { name: "36-outside-done", fixture: "outside-done", act: tab(/Changes/) },
  { name: "37-same-folder", fixture: "same-folder" },
  { name: "38-same-folder-done", fixture: "same-folder-done" },
  { name: "10-ask-first-diff", fixture: "ask-diff" },
  { name: "11-failed", fixture: "failed-check", act: async (page) => {
    await page.getByRole("button", { name: "Show output" }).click();
  } },
  { name: "12-failed-before", fixture: "failed-before" },
  { name: "13-stopped", fixture: "stopped" },
  { name: "14-unchecked", fixture: "unchecked" },
  { name: "16-old-log", fixture: "old-log" },
  { name: "17-long-run", fixture: "long-run" },
  { name: "18-plan-used-up", fixture: "plan-used-up" },
  { name: "19-model-picker", fixture: "go-usage", act: async (page) => {
    await page.getByRole("button", { name: /^Model:/ }).click();
    await page.getByRole("textbox", { name: "Search models" }).waitFor();
  } },
  { name: "20-model-picker-connect", fixture: "go-missing", act: async (page) => {
    await page.getByRole("button", { name: /^Model:/ }).click();
    await page.getByRole("button", { name: "Connect" }).waitFor();
  } },
  { name: "21-settings-go-usage", fixture: "go-usage", act: async (page, { size }) => {
    if (size === "phone") await page.getByRole("button", { name: "Projects and runs" }).click();
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("meter").first().waitFor();
  } },
  // The refused key is the point of this one, so its 400 is expected.
  { name: "22-settings-go-missing", fixture: "go-missing", expected: /status of 400/, act: async (page, { size }) => {
    if (size === "phone") await page.getByRole("button", { name: "Projects and runs" }).click();
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByLabel("OpenCode Go key").fill("wrong");
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await page.getByText("That key was not accepted.").waitFor();
  } },
  { name: "23-diff", fixture: "fix-verified", act: async (page) => {
    await page.getByRole("button", { name: "View changes" }).click();
    await page.getByRole("region", { name: /Changes in/ }).waitFor();
  } },
  { name: "24-drawer", fixture: "fix-verified", sizes: ["phone"], act: async (page) => {
    await page.getByRole("button", { name: "Projects and runs" }).click();
  } },
  { name: "25-mode-picker", fixture: "fix-verified", act: async (page) => {
    await page.getByRole("button", { name: /^Mode:/ }).click();
  } },
  { name: "26-undone", fixture: "fix-verified", act: async (page) => {
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Undo 2 files" }).click();
    await page.getByText(/Undone:/).waitFor();
  } },
  { name: "27-answered-and-steering", fixture: "outside-ask", act: async (page) => {
    await page.getByRole("button", { name: "Yes, push" }).first().click();
    await page.getByText(/You answered/).waitFor();
  } },
  { name: "29-palette", fixture: "fix-verified", act: async (page) => {
    await page.keyboard.press("Control+k");
    await page.getByRole("option", { name: "Settings" }).waitFor();
  } },
  { name: "30-palette-search", fixture: "fix-verified", act: async (page) => {
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill("report");
    await page.getByText("Said in runs").waitFor();
  } },
  { name: "31-slash-list", fixture: "fix-verified", act: async (page) => {
    await page.getByRole("textbox", { name: "Message" }).pressSequentially("/");
    await page.getByRole("option", { name: /\/fleet/ }).waitFor();
  } },
  { name: "32-shown", fixture: "shown" },
  { name: "39-wide-table", fixture: "wide-table" },
  { name: "43-many-images", fixture: "many-images" },
  { name: "40-next-note", fixture: "next-note" },
  { name: "41-film", fixture: "film", act: tab(/Changes/) },
  { name: "42-no-project", fixture: "no-projects" },
  { name: "33-question", fixture: "question" },
  { name: "42-connected-tools", fixture: "empty", act: async (page, { size }) => {
    if (size === "phone") await page.getByRole("button", { name: "Projects and runs" }).click();
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByText("37 tools").waitFor();
    await page.getByText("Connected tools").scrollIntoViewIfNeeded();
  } },
  { name: "28-add-project", fixture: "empty", act: async (page, { size }) => {
    if (size === "phone") await page.getByRole("button", { name: "Projects and runs" }).click();
    await page.getByRole("button", { name: "Add a project" }).click();
    await page.getByText("Documents").waitFor();
  } },
];
