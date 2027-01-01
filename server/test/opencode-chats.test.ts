// His chats in OpenCode are in Stolos too, and what he does in one is there in the other.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { both, DAY, pause, until } from "./opencode-kit.ts";

test("the list holds his chats: what he looked at, what works and what is new, not what programs left behind", async (t) => {
  const ids: Record<string, string> = {};
  const { row, store, folder } = await both(t, (oc, folder) => {
    const at = folder("garden"), old = Date.now() - 5 * DAY;
    const add = (name: string, time: object = {}, more: object = {}) => (ids[name] = oc.chat(at, { title: name, asked: "x", time, ...more }));
    add("looked at", { viewed: old, updated: old, idle: old });
    add("new and not seen", { viewed: undefined });
    add("old, never seen", { viewed: undefined, updated: old, idle: old, busy: old });
    add("too long ago", { viewed: 1, updated: Date.now() - 40 * DAY });
    add("put away", { archived: Date.now() });
    add("a helper", {}, { parentID: ids["looked at"] });
    add("never asked anything", { busy: undefined });
    add("its folder is gone", {});
    oc.chats.get(ids["its folder is gone"])!.rec.location.directory = at + "/gone";
    add("works", { viewed: undefined, updated: old });
    oc.active.add(ids.works);
  });
  const listed = Object.keys(ids).filter((name) => row(ids[name]));
  assert.deepEqual(listed, ["looked at", "new and not seen", "works"]);
  assert.equal(row(ids.works)!.status, "running");
  assert.deepEqual(store.listProjects().map((p) => [p.path, p.guest]), [[folder("garden"), true]]);
});

test("a chat stands under its repository; a folder he takes off goes with its chats, and both come back", async (t) => {
  let inside = "";
  const { api, oc, row, store, folder } = await both(t, (oc, folder) => {
    fs.mkdirSync(path.join(folder("shop"), ".git"));
    inside = oc.chat(folder("shop/src/deep"), { asked: "x" });
  });
  const project = store.getProject(row(inside)!.projectId)!;
  assert.equal(project.path, folder("shop"));
  assert.equal((await api("POST", "projects/" + project.id + "/remove", {})).status, 200);
  assert.equal(row(inside), undefined);
  assert.ok(oc.chats.has(inside), "it stays in OpenCode");
  oc.says(inside, "more");
  await pause(300);
  assert.equal(row(inside), undefined, "what happens there does not bring it back");
  await api("POST", "projects", { path: folder("shop") });
  assert.equal(row(inside)!.title, "A chat");
  assert.equal(store.getProject(row(inside)!.projectId)!.guest, undefined);
});

test("a run begun in Stolos is a chat in OpenCode from its first words, and goes on from either side", async (t) => {
  const { api, oc, row, of, words, folder } = await both(t);
  const { project } = await api("POST", "projects", { path: folder("garden") });
  const { session } = await api("POST", "sessions", { projectId: project.id });
  assert.equal(oc.got.length, 0, "no empty chat in OpenCode");
  assert.equal(session.model, "plan/big", "what OpenCode takes when none was picked");
  assert.match(session.id, /^ses_[0-9a-f]{12}[0-9A-Za-z]{14}$/);
  await api("POST", "sessions/" + session.id + "/model", { connection: "opencode", model: "plan/big", effort: "max" });
  await api("POST", "sessions/" + session.id + "/prompt", { text: "Paint the fence", images: [{ mimeType: "image/png", data: "iVBORw0KGgo=" }] });
  assert.deepEqual(oc.got.map((g) => [g.method, g.at]), [["POST", ""], ["POST", session.id + "/prompt"]]);
  assert.deepEqual(oc.got[0]!.body, { id: session.id, location: { directory: folder("garden") }, model: { providerID: "plan", id: "big", variant: "max" } });
  await oc.writes(session.id, "I paint it now. ", [{ name: "shell", input: { command: "paint" } }]);
  await oc.writes(session.id, "The fence is white.");
  await oc.rests(session.id);
  await until("the end", () => of(session.id, "turn.ended").length);
  assert.equal(words(of(session.id)), "I paint it now. The fence is white.");
  assert.deepEqual(of(session.id, "user.message", "turn.started", "tool.call", "turn.ended").map((e) => e.type), ["user.message", "turn.started", "tool.call", "turn.ended"]);

  oc.says(session.id, "And the gate?");
  await oc.writes(session.id, "The gate too.");
  await oc.rests(session.id);
  await until("the second end", () => of(session.id, "turn.ended").length === 2);
  const page = await api("GET", "sessions/" + session.id);
  assert.deepEqual(page.events.filter((e: any) => e.type === "user.message").map((e: any) => e.data.text), ["Paint the fence", "And the gate?"]);
  assert.equal(page.events.find((e: any) => e.type === "user.message").data.images.length, 1);
  await until("at rest", () => row(session.id)!.status === "idle");
  assert.equal(row(session.id)!.mine, true);
});

test("a question is answered on either side, and a stopped run is stopped there", async (t) => {
  const { api, oc, row, of } = await both(t, (oc, folder) => void oc.chat(folder("garden"), { id: "ses_ask", asked: "x" }));
  await api("GET", "sessions/ses_ask");
  oc.says("ses_ask", "Which colour?");
  const form = { title: "Colour", fields: [{ key: "q0", type: "string", title: "Which?", options: [{ value: "w", label: "White" }, { value: "g", label: "Green" }] }, { key: "q1", type: "boolean", title: "Gloss?" }] };
  oc.asks("ses_ask", "form", form);
  const first = await until("the first question", () => of("ses_ask", "ask")[0]);
  await until("the list says so", () => row("ses_ask")!.status === "attention");
  assert.equal(first.data.title, "Which?");
  await api("POST", "sessions/ses_ask/answer", { id: first.data.id, choice: "o1" });
  const second = of("ses_ask", "ask")[1]!;
  assert.equal(second.data.title, "Gloss?");
  assert.equal(oc.got.filter((g) => g.at.includes("/form/")).length, 0, "sent once all is answered");
  await api("POST", "sessions/ses_ask/answer", { id: second.data.id, choice: "reply", text: "yes please" });
  assert.deepEqual(oc.got.at(-1)!.body, { answer: { q0: "g", q1: true } });
  assert.equal((await api("POST", "sessions/ses_ask/answer", { id: second.data.id, choice: "no" })).status, 409);

  oc.asks("ses_ask", "permission", { action: "shell", resources: ["paint"], metadata: { command: "paint --now" } });
  const may = await until("may it", () => of("ses_ask", "ask")[2]);
  assert.equal(may.data.command, "paint --now");
  oc.chats.get("ses_ask")!.permission = [];
  oc.tell("permission.replied", { sessionID: "ses_ask", requestID: may.data.id, reply: "once" });
  await until("settled there, settled here", () => of("ses_ask", "ask.done").length === 3);
  await api("POST", "sessions/ses_ask/cancel", {});
  const end = await until("stopped", () => of("ses_ask", "turn.ended")[0]);
  assert.equal(end.data.stopReason, "cancelled");
});

test("helpers work on after the answer: the run says so, shows what one asks and is done when they are", async (t) => {
  const { api, oc, row, of, folder } = await both(t, (oc, folder) => void oc.chat(folder("garden"), { id: "ses_top", asked: "x" }));
  await api("GET", "sessions/ses_top");
  oc.says("ses_top", "Get help");
  const helper = oc.chat(folder("garden"), { parentID: "ses_top", title: "Cut the hedge" });
  oc.tell("session.created", { sessionID: helper });
  oc.works(helper);
  await until("it is in the crew", () => of("ses_top", "helper").length);
  await oc.writes("ses_top", "It is on its way.");
  await oc.rests("ses_top");
  const end = await until("the answer", () => of("ses_top", "turn.ended")[0]);
  assert.equal(end.data.going, 1);
  await until("the list shows work", () => row("ses_top")!.status === "running");
  oc.asks(helper, "permission", { action: "shell", metadata: { command: "snip" } });
  const ask = await until("its question", () => of("ses_top", "ask")[0]);
  assert.deepEqual([ask.data.from, ask.data.background], ["Cut the hedge", true]);
  await api("POST", "sessions/ses_top/answer", { id: ask.data.id, choice: "once" });
  assert.match(oc.got.at(-1)!.at, new RegExp("^" + helper + "/permission/"));
  await api("POST", "sessions/ses_top/prompt", { text: "to Cut the hedge: shorter" });
  assert.deepEqual([oc.got.at(-1)!.at, oc.got.at(-1)!.body.text], [helper + "/prompt", "shorter"]);
  oc.takes(helper);
  await oc.writes(helper, "The hedge is cut.");
  await oc.rests(helper);
  const last = await until("it is back", () => of("ses_top", "helper").find((e) => e.data.state === "done"));
  assert.equal(last.data.report, "The hedge is cut.");
  await until("and the run rests", () => row("ses_top")!.status === "idle");
});

test("a helper found at work says what it does, and one that was just sent out is not called stopped", async (t) => {
  const { api, folder, oc } = await both(t, (oc, folder) => {
    oc.chat(folder("garden"), { id: "ses_top", asked: "x" });
    for (const [id, title] of [["ses_test", "Test it"], ["ses_think", "Think"]]) oc.chat(folder("garden"), { id, title, parentID: "ses_top", time: { created: Date.now() + 5 } });
    oc.keep("ses_test", { type: "assistant", content: [{ type: "tool", id: "c", name: "shell", state: { status: "running", input: { command: "npm test" } } }] });
    oc.keep("ses_think", { type: "assistant", content: [{ type: "text", text: "Hm" }] });
    for (const id of ["ses_top", "ses_test", "ses_think"]) oc.active.add(id);
  });
  oc.chat(folder("garden"), { id: "ses_new", title: "New", parentID: "ses_top", time: { created: Date.now() + 5 } });
  const { events } = await api("GET", "sessions/ses_top");
  const rows = Object.fromEntries(events.filter((e: any) => e.type === "helper").map((e: any) => [e.data.name, [e.data.state, e.data.doing]]));
  assert.deepEqual(rows, { "Test it": ["working", "Running a check"], Think: ["working", "Thinking it through"], New: ["working", "Thinking it through"] });
});

test("words added while it works wait, can be taken back, and are taken in once", async (t) => {
  const { api, oc, of } = await both(t, (oc, folder) => void oc.chat(folder("garden"), { id: "ses_add", asked: "x" }));
  await api("GET", "sessions/ses_add");
  oc.says("ses_add", "Go");
  await until("it works", () => of("ses_add", "turn.started").length);
  await api("POST", "sessions/ses_add/steer", { text: "not this" });
  const held = await until("it waits", () => of("ses_add", "turn.held")[0]);
  await api("POST", "sessions/ses_add/takeback", { id: held.data.id });
  await until("taken back", () => of("ses_add", "turn.withdrawn").length);
  await api("POST", "sessions/ses_add/steer", { text: "but this" });
  await until("it waits too", () => of("ses_add", "turn.held").length === 2);
  oc.takes("ses_add");
  await until("taken in", () => of("ses_add", "turn.taken").length);
  await oc.writes("ses_add", "Both.");
  await oc.rests("ses_add");
  await until("the end", () => of("ses_add", "turn.ended").length);
  assert.deepEqual(of("ses_add", "turn.steered").map((e) => e.data.text), ["not this", "but this"]);
  assert.equal(of("ses_add", "user.message").length, 1);
});

test("other models in OpenCode: every open screen is told, once", async (t) => {
  const { oc, seen, runs } = await both(t, (oc) => void (oc.models = []));
  assert.equal((await runs.chats!.models())?.length, 0);
  oc.models = [{ id: "new", providerID: "plan", name: "New One", type: "chat" } as any];
  for (let i = 0; i < 3; i++) oc.tell("model.updated", {});
  await until("told", () => seen.some((e) => e.type === "models.changed"));
  assert.deepEqual((await runs.chats!.models())!.map((m) => m.name), ["New One · My Plan"]);
  await pause(350);
  assert.equal(seen.filter((e) => e.type === "models.changed").length, 1);
});

test("names, models, what was seen and what is gone are the same on both sides", async (t) => {
  const { api, oc, row, store, folder } = await both(t, (oc, folder) => {
    oc.chat(folder("garden"), { id: "ses_one", asked: "x", time: { viewed: Date.now() - 50_000 } });
    oc.chat(folder("garden"), { id: "ses_two", asked: "x" });
  });
  assert.equal(row("ses_one")!.unseen, true);
  await api("POST", "sessions/ses_one/seen", {});
  await until("seen", () => !row("ses_one")!.unseen);
  await api("POST", "sessions/ses_one/rename", { title: "  The   fence " });
  assert.equal(oc.chats.get("ses_one")!.rec.title, "The fence");
  oc.chats.get("ses_one")!.rec.title = "The gate";
  oc.tell("session.renamed", { sessionID: "ses_one" });
  await until("named there", () => row("ses_one")!.title === "The gate");
  await api("POST", "sessions/ses_one/model", { connection: "opencode", model: "shop/a/small", effort: "max" });
  assert.deepEqual(oc.chats.get("ses_one")!.rec.model, { providerID: "shop", id: "a/small" }, "an effort it does not know is left out");
  assert.equal((await api("POST", "sessions/ses_one/model", { connection: "fx", model: "other" })).status, 400, "it cannot leave OpenCode");
  await api("POST", "sessions/ses_one/remove", {});
  assert.ok(!oc.chats.has("ses_one"));
  oc.chats.delete("ses_two");
  oc.tell("session.deleted", { sessionID: "ses_two" });
  await until("gone", () => !store.listSessions().length);
  // A new run takes the model he used last, and one without a project goes to his home folder.
  const later = Date.now() + 1_000;
  oc.chat(folder("garden"), { id: "ses_three", asked: "x", model: { providerID: "plan", id: "big", variant: "low" }, time: { busy: later, idle: later, viewed: later } });
  await api("POST", "sessions/ses_three/show", {});
  const { session } = await api("POST", "sessions", {});
  assert.deepEqual([session.model, session.effort], ["plan/big", "low"]);
  assert.equal(store.getProject(session.projectId)!.name, "Home");
});