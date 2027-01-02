// The side of a chat, in Stolos and in OpenCode: what its plain functions say, what a chat is called, and its pictures.
import test from "node:test";
import assert from "node:assert/strict";
import { goesAlong } from "../../opencode/gui/along.ts";
import { columnOnce } from "../../opencode/gui/column.ts";
import { asksHim } from "../../opencode/gui/may.ts";
import { chatName, firstText, isPoorName } from "../../opencode/gui/names.ts";
import { createRecent } from "../../opencode/gui/recent.ts";
import { firstWords, moment, openTicks, pictureName, picturesIn, plansOf, saidLast, shortTick, standing, titleOf, took } from "../../opencode/gui/side.ts";
import { soldierPixels } from "../../opencode/gui/soldiers.ts";
import { OpenChats } from "../src/opencode/open.ts";
import { Talk } from "../src/opencode/talk.ts";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const shot = (name: string, uri = PNG) => ({ type: "file", mime: "image/png", uri, name });
const step = (id: string, content: object[], more = {}) => ({ type: "tool", id, name: "execute", state: { status: "completed", input: {}, content }, time: { created: 5, completed: 9 }, ...more });
const answer = (id: string, content: object[], created = 1) => ({ id, type: "assistant", time: { created }, content });

test("one line says what its agent said last, and nothing of how it was written", () => {
  assert.equal(firstWords("## Result\nIt works."), "Result");
  assert.equal(firstWords("**Yes.** The shop opens in one second. More follows."), "Yes. The shop opens in one second.");
  assert.equal(firstWords("```js\ncode\n```\n| a | b |\n- The [menu](x) closes: it did not before"), "The menu closes: it did not before");
  assert.equal(firstWords(""), "");
  const text = (t: string) => ({ type: "text", text: t });
  assert.equal(saidLast([answer("b", [step("s", [])]), answer("a", [text("First."), text("I look at the menu now.")])]), "I look at the menu now.");
});

test("the panel goes along from chat to chat, and stays closed where he closed it", () => {
  const open = new Map<string, string>(), opened: string[] = [], now = { at: "", narrow: false };
  const kept = () => { const all = new Map<string, boolean>(); return { Get: (id: string) => all.get(id) ?? false, Set: (id: string, value: boolean) => void all.set(id, value) }; };
  const layout = {
    PanelState: (panel: string, id: string) => (open.get(id) === panel ? "visible" : open.has(id) ? "hidden" : "closed"),
    RegionOpen: (id: string) => open.has(id), Narrow: () => now.narrow, OpenPanel: (panel: string) => (opened.push(now.at), void open.set(now.at, panel)),
  };
  const go = goesAlong(layout, "main", { shut: kept(), had: kept() });
  const to = (id: string) => { now.at = id; go(id || undefined); return open.get(id) ?? "closed"; };
  assert.equal(to("a"), "closed", "nobody has asked for it yet");
  assert.equal(to("b"), "closed");
  open.set("b", "main");
  assert.equal(to("c"), "main", "open where he was: open where he goes");
  open.delete("c");
  assert.equal(to("b"), "main");
  assert.equal(to("c"), "closed", "he closed it there");
  assert.equal(to("d"), "closed", "and it does not come back from a chat without it");
  open.set("c", "main");
  to("c");
  assert.equal(to(""), "closed");
  assert.equal(to("d"), "main", "the start screen in between changes nothing");
  open.set("e", "files");
  assert.equal(to("e"), "files", "another panel of his is left alone");
  to("d");
  now.narrow = true;
  assert.equal(to("f"), "closed", "it would cover the chat");
  assert.deepEqual(opened, ["c", "d"]);
});

test("the panel is a column once per chat, also when its window was too narrow for one at first", () => {
  const sized = new Map<string, boolean>(), app = { window: 1225, open: false, asked: 0, width: 0 };
  /** As the app does it: a width that does not fit is forgotten, and without one the side takes two thirds. */
  const layout = {
    RegionOpen: () => app.open,
    SideWidth: () => Math.min(app.width || (app.window * 2) / 3, app.window - 322),
    ResizeSide: (width: number) => { app.asked++; if (width <= app.window - 322) app.width = width; },
  };
  let waits: (() => void)[] = [], chat = "a";
  const pass = (times: number) => { for (let i = 0; i < times && waits.length; i++) { const now = waits; waits = []; now.forEach((run) => run()); } };
  const fit = columnOnce(layout, { Get: (id) => sized.get(id) ?? false, Set: (id, value) => void sized.set(id, value) }, () => chat, (_, then) => void waits.push(then));
  fit("a"); pass(3); app.open = true; pass(5);
  assert.deepEqual([layout.SideWidth(), sized.get("a"), waits.length], [400, true, 0]);
  app.width = 600; fit("a"); pass(20);
  assert.equal(layout.SideWidth(), 600, "what he drags stays");
  Object.assign(app, { window: 560, width: 0 }); chat = "b"; fit("b"); pass(40);
  assert.deepEqual([layout.SideWidth(), sized.get("b") ?? false], [238, false], "no room for a column");
  app.width = 200; const asked = app.asked; pass(10);
  assert.deepEqual([layout.SideWidth(), app.asked], [200, asked], "his hand is left alone there too");
  Object.assign(app, { window: 1225, width: 0 }); pass(3);
  assert.deepEqual([layout.SideWidth(), sized.get("b"), waits.length], [400, true, 0]);
  chat = "c"; fit("c"); app.open = false; pass(40);
  assert.equal(waits.length, 0, "a panel that is not opened is not waited for");
  Object.assign(app, { window: 560, open: true, width: 0 }); fit("c"); pass(30); chat = "a"; pass(2);
  assert.equal(waits.length, 0, "he went elsewhere");
});

test("what is still open is one short line, without its number, its day or how it was settled", () => {
  assert.equal(shortTick("5.1 the side is worth looking at: not a list (and the same there)"), "The side is worth looking at");
  assert.equal(shortTick('Dec 31 12:24 and 12:27 PM (by phone): "The report never arrived, no mail" · seen'), "The report never arrived, no mail");
  assert.equal(shortTick("Dec 31 12:53 PM: move the sign to the door"), "Move the sign to the door");
  assert.equal(shortTick("N3 both restarted once · 16:20, seen"), "Both restarted once");
  assert.equal(shortTick("2 kg of apples in the list"), "2 kg of apples in the list");
  assert.deepEqual(openTicks([{ text: "a thing done", done: true }, { text: "a thing open", done: false }]).map((t) => t.text), ["A thing open"]);
});

test("a chat is called by what it is about, not by the skill or the path it began with", () => {
  assert.equal(chatName("/tidy Read /home/me/notes/2026-12-30-shop-audit.md completely first, then look around"), "Shop audit");
  assert.equal(chatName("/tidy /check (first look at every page of the shop)"), "First look at every page of the shop)");
  assert.equal(chatName("Load the `tidy` skill and follow it. Arguments: clean the cellar"), "Clean the cellar");
  assert.equal(chatName("Read /home/me/README.md and then mend the fence"), "Then mend the fence");
  assert.equal(chatName("/tidy-up-all"), "Tidy up all");
  assert.equal(chatName("make the menu close"), "Make the menu close");
  assert.deepEqual(["/tidy Read /home/me/no…", "/tidy", "Read /x/y.md", "Load the `tidy` skill and follow it. Arg…", "Read the letters", "Fix /etc paths"].map(isPoorName), [true, true, true, true, false, false]);
  assert.equal(firstText([{ type: "synthetic", text: "A goal.\n<untrusted_objective>\n/tidy the cellar\n</untrusted_objective>" }, { type: "user", text: "go" }]), "/tidy the cellar");
  assert.equal(firstText([{ type: "synthetic", text: "x" }, { type: "user", text: "go", metadata: { displayText: "Go on" } }]), "Go on");
});

test("the pictures of a chat, newest first, are read once and stay while only its end is read again", async () => {
  const all = [answer("m3", [step("s3", [{ type: "text", text: "ok" }, shot("/a/phone.png"), shot("/a/desk-2.png")])], 3), answer("m2", [step("s2", [shot("x.svg", "blob:1")])], 2), answer("m1", [step("s1", [shot("/a/0123456789ab.png")])], 1)];
  assert.deepEqual(picturesIn(all).map((p) => [p.key, p.name]), [["m3:s3:2", "Desk 2"], ["m3:s3:1", "Phone"], ["m1:s1:0", "Picture"]]);
  assert.equal(pictureName(undefined), "Picture");
  let now = [...all];
  const asked: number[] = [], recent = createRecent(async (_id, limit) => (asked.push(limit), now.slice(0, limit)));
  assert.equal((await recent.of("c")).pictures.length, 3);
  assert.equal(JSON.stringify((await recent.of("c")).messages).includes("base64"), false, "the messages are kept without what is in the pictures");
  now = [answer("m4", [step("s4", [shot("/a/new.png")])], 4), ...all];
  assert.deepEqual((await recent.of("c")).pictures.map((p) => p.name), ["New", "Desk 2", "Phone", "Picture"]);
  assert.deepEqual([asked[0]! > asked[1]!, asked.length], [true, 3]);
  for (const id of ["d", "e", "f", "g", "h"]) await recent.of(id);
  assert.deepEqual([recent.has("c"), recent.pictures("c"), recent.has("h")], [false, [], true]);
});

test("how a chat stands: since he asked, or when it was over", () => {
  const user = { id: "u", type: "user", text: "Do it", time: { created: 100 } };
  const said = answer("a", [{ type: "text", text: "Both pages are mended." }], 150);
  const session = { outcome: "succeeded", time: { busy: 100, idle: 400 } };
  assert.deepEqual(standing(session, [said, user], { works: false, waits: false }), { how: "done", from: 100, to: 400, said: "Both pages are mended.", waited: 0 });
  assert.equal(standing({ ...session, outcome: "interrupted" }, [said, user], { works: false, waits: false }).how, "stopped");
  assert.equal(standing(session, [said, user], { works: true, waits: true }).how, "waits");
  assert.equal(standing({ time: {} }, [], { works: false, waits: false }).how, "new");
  const asked = answer("q", [{ type: "tool", name: "question", time: { created: 120, ran: 130, completed: 330 } }], 120);
  assert.equal(standing(session, [said, asked, user], { works: false, waits: false }).waited, 200, "his time, not its");
  assert.deepEqual([titleOf("done", false), titleOf("done", true), titleOf("works", true)], ["Finished", "Ended", "Working"], "steps of its plan are still open");
  assert.deepEqual([0, 120, 5_200, 59_700, 118_600, 1_500_000, 3_700_000].map(took), ["", "took 1 s", "took 5 s", "took 1 min", "took 2 min", "took 25 min", "took 1 h 1 min"]);
});

test("what waits for him is said, not that something does", () => {
  const form = { title: "Questions", fields: [{ key: "a", description: "Which colour should it be?" }, { key: "b", description: "And how big?" }] };
  assert.equal(asksHim([], [form]), "Which colour should it be?");
  assert.equal(asksHim(null, null), "");
  assert.equal(asksHim([{ action: "shell", metadata: { command: "rm -rf old" } }], []), "May it do this? Deleting files");
  assert.equal(asksHim([{ action: "bash", resources: ["./own-tool $(x)"] }], []), "May it run this? ./own-tool $(x)");
  assert.equal(asksHim([{ action: "edit", metadata: { files: [{ file: "/home/x/shop/shop.css" }] } }], []), "May it change this? shop.css");
  assert.equal(asksHim([{ action: "external_directory", resources: ["/var/log"] }], []), "May it work outside the project? /var/log");
});

test("of each plan the window that is closest to its end, the fullest plan first", () => {
  const plans = plansOf({ connections: [
    { name: "One", quota: [{ label: "5 hours", percent: 99.6, resetsAt: "2027-01-01T20:00:00Z" }, { label: "This week", percent: 40 }] },
    { name: "Two", quota: [], usage: [{ label: "30d limit", percent: 12 }] }, { name: "None" }, null,
  ] });
  assert.deepEqual(plans, [{ name: "One", window: "5 hours", percent: 100, resets: Date.parse("2027-01-01T20:00:00Z") }, { name: "Two", window: "30 days", percent: 12, resets: 0 }]);
  assert.deepEqual(plansOf(null), []);
  const at = new Date(2027, 0, 4, 1, 0).getTime();
  assert.deepEqual([moment(at, new Date(2027, 0, 1, 16).getTime()), moment(at, new Date(2027, 0, 3, 16).getTime()), moment(at, new Date(2027, 0, 4, 9).getTime()), moment(at, new Date(2026, 11, 1).getTime())], ["Monday 1:00 AM", "tomorrow 1:00 AM", "1:00 AM", "Jan 4"]);
});

test("a soldier is drawn in whole pixels, with nothing around it", () => {
  const { pixels, size } = soldierPixels("builder", "general", 2);
  assert.deepEqual([size, pixels.length, pixels[3]], [28, 28 * 28 * 4, 0]);
  assert.ok(pixels.some((v, i) => i % 4 === 3 && v === 255));
});

test("the pictures a step gave back in OpenCode have a name each, and the screen gets what is behind it", async () => {
  const message = answer("msg_1a", [{ type: "text", text: "Look" }, step("call_1", [{ type: "text", text: "two" }, shot("/a/phone.png"), shot("x", "blob:1")])]);
  const talk = new Talk("ses_1", 0);
  talk.take([{ id: "msg_0", type: "user", text: "Show me", time: { created: 0 } }, message]);
  talk.take([message]);
  assert.deepEqual(talk.log.filter((e) => e.type === "tool.pictures").map((e) => e.data), [{ names: ["msg_1a-1-1"] }]);
  const asked: string[] = [];
  const service = { call: async (_: string, where: string) => (asked.push(where), { data: message }) };
  const chats = new OpenChats(service as never, { send: () => {}, works: () => false, size: () => 0, page: async () => "" });
  const got = await chats.picture("ses_1", "msg_1a-1-1");
  assert.deepEqual([got?.type, got?.bytes.toString("latin1").slice(1, 4)], ["image/png", "PNG"]);
  assert.equal(await chats.picture("ses_1", "msg_1a-1-2"), null, "one that is not in the message");
  assert.equal(await chats.picture("ses_1", "../../etc/passwd"), null);
  assert.deepEqual(asked, ["session/ses_1/message/msg_1a"], "a message is read once for all its pictures");
});