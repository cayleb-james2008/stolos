// A day with both windows open: stopping, skipping, asking first, looking back, searching, and helpers. What is done in one
// shows in the other, and nothing is lost on the way.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { SKIPPED } from "../../shared/skipped.ts";
import { both, DAY, pause, until, type FakeOpenCode } from "./opencode-kit.ts";

const one = (id: string, more: object = {}) => (oc: FakeOpenCode, folder: (name: string) => string) => void oc.chat(folder("garden"), { id, asked: "x", ...more });

test("stopped while something waits, from either window: it goes on with that, which is said once", async (t) => {
  const { api, oc, row, of } = await both(t, one("ses_stop"));
  await api("GET", "sessions/ses_stop");
  for (const [nth, stop] of [() => api("POST", "sessions/ses_stop/cancel", {}), () => oc.stops("ses_stop")].entries()) {
    oc.says("ses_stop", "Tidy up " + nth);
    await until("it works", () => of("ses_stop", "turn.started").length === 2 * nth + 1);
    await api("POST", "sessions/ses_stop/steer", { text: "and make it blue " + nth });
    await until("it waits", () => of("ses_stop", "turn.held").length === nth + 1);
    await stop();
    await until("it goes on", () => of("ses_stop", "turn.started").length === 2 * nth + 2);
    const added = of("ses_stop", "turn.steered").at(-1)!.data.id, said = of("ses_stop", "user.message").at(-1)!.data;
    assert.deepEqual([said.text, said.again], ["and make it blue " + nth, [added]]);
    assert.equal(of("ses_stop", "turn.withdrawn").length, 0, "nothing he said is gone");
    await until("the list says it works", () => row("ses_stop")!.status === "running");
    await oc.writes("ses_stop", "Blue.");
    await oc.rests("ses_stop");
    await until("the end", () => of("ses_stop", "turn.ended").length === 2 * nth + 2);
  }
  assert.deepEqual(of("ses_stop", "turn.ended").map((e) => e.data.stopReason), ["cancelled", "end_turn", "cancelled", "end_turn"]);
  assert.deepEqual(of("ses_stop", "notice").map((e) => e.data.text), ["Stopped", "Stopped"]);
});

test("it works: the chat says so before its model has said a word, also when a helper began it", async (t) => {
  const { api, oc, of } = await both(t, one("ses_back"));
  await api("GET", "sessions/ses_back");
  oc.works("ses_back");
  oc.keep("ses_back", { type: "synthetic", text: "A helper is back" });
  oc.tell("session.inbox.delivered", { sessionID: "ses_back" });
  await until("it thinks", () => of("ses_back", "turn.started").length);
  await oc.writes("ses_back", "All done.");
  await oc.rests("ses_back");
  await until("the end", () => of("ses_back", "turn.ended").length);
  await pause(200);
  assert.equal(of("ses_back", "turn.started").length, 1);
});

test("Ask first is a rule of that one chat in OpenCode, from its first words or later", async (t) => {
  const deny = { action: "shell", resource: "rm *", effect: "deny" };
  const { api, oc, row, folder } = await both(t, one("ses_old", {}));
  oc.chats.get("ses_old")!.rec.permissions = [deny];
  const { project } = await api("POST", "projects", { path: folder("garden") });
  const { session } = await api("POST", "sessions", { projectId: project.id });
  assert.equal((await api("POST", "sessions/" + session.id + "/config", { configId: "mode", value: "ask" })).session.mode, "ask");
  await api("POST", "sessions/" + session.id + "/prompt", { text: "Paint" });
  const asks = ["shell", "edit"].map((action) => ({ action, resource: "*", effect: "ask" }));
  assert.deepEqual(oc.got.find((g) => g.at === "")!.body.permissions, asks);
  await pause(200);
  assert.equal(row(session.id)!.mode, "ask", "and it stays so");
  await api("POST", "sessions/ses_old/config", { configId: "mode", value: "ask" });
  assert.deepEqual(oc.chats.get("ses_old")!.rec.permissions, [...asks, deny], "what was forbidden stays forbidden: the last rule decides");
  await api("POST", "sessions/ses_old/config", { configId: "mode", value: "auto" });
  assert.deepEqual([oc.chats.get("ses_old")!.rec.permissions, row("ses_old")!.mode], [[deny], "auto"]);
  assert.equal((await api("POST", "sessions/ses_old/config", { configId: "mode", value: "full-access" })).status, 400);
});

test("an old chat still holds what he answered, what he skipped and the files he sent", async (t) => {
  const { api } = await both(t, (oc, folder) => {
    oc.chat(folder("garden"), { id: "ses_past", asked: "x" });
    const questions = [{ header: "Colour", question: "Which colour?", options: [{ label: "Red" }] }];
    const asked = (id: string, state: object) => oc.keep("ses_past", { type: "assistant", content: [{ type: "tool", id, name: "question", state: { input: { questions }, ...state }, time: { created: 1, completed: 2 } }], finish: "tool-calls" });
    oc.keep("ses_past", { type: "user", text: "read this\nAttached file: \`/home/x/check.sh\`", metadata: { displayText: "read this", attachments: [{ name: "check.sh", mime: "text/plain", path: "/home/x/check.sh" }] } });
    asked("call_1", { status: "completed", metadata: { answers: [["Red"]] } });
    asked("call_2", { status: "error", error: { message: "The user dismissed this question" } });
    oc.keep("ses_past", { type: "idle", outcome: "succeeded" });
  });
  const { events } = await api("GET", "sessions/ses_past");
  const all = (type: string) => events.filter((e: any) => e.type === type).map((e: any) => e.data);
  assert.deepEqual(all("user.message").map((d: any) => [d.text, d.files]), [["x", undefined], ["read this", ["check.sh"]]]);
  assert.deepEqual(all("ask").map((d: any) => d.title), ["Which colour?", "Which colour?"]);
  assert.deepEqual(all("ask.done").map((d: any) => [d.text, d.by]), [["Red", "you"], [undefined, "you"]]);
});

test("a question he skips is closed in OpenCode with a word why, and one closed there is his doing too", async (t) => {
  const { api, oc, of } = await both(t, one("ses_skip"));
  await api("GET", "sessions/ses_skip");
  const form = (n: number) => ({ title: "Colour", metadata: { kind: "question", tool: { id: "call_" + n } }, fields: Array.from({ length: n }, (_, i) => ({ key: "q" + i, type: "string", title: "Which " + i })) });
  oc.says("ses_skip", "Go");
  oc.asks("ses_skip", "form", form(1));
  const first = await until("asked", () => of("ses_skip", "ask")[0]);
  await api("POST", "sessions/ses_skip/answer", { id: first.data.id, choice: "reply", text: SKIPPED });
  assert.deepEqual([oc.got.at(-1)!.method, oc.got.at(-1)!.at.split("/")[1], oc.got.at(-1)!.why], ["DELETE", "form", SKIPPED]);
  await oc.writes("ses_skip", "", [{ name: "question", id: "call_1", input: { questions: [{ question: "Which 0" }] } }]);
  oc.asks("ses_skip", "form", form(2));
  const second = await until("asked again", () => of("ses_skip", "ask")[1]);
  await api("POST", "sessions/ses_skip/answer", { id: second.data.id, choice: "reply", text: SKIPPED });
  await api("POST", "sessions/ses_skip/answer", { id: of("ses_skip", "ask")[2]!.data.id, choice: "reply", text: "Blue" });
  assert.deepEqual(oc.got.at(-1)!.body, { answer: { q0: SKIPPED, q1: "Blue" } });
  oc.asks("ses_skip", "form", form(1));
  const last = await until("and again", () => of("ses_skip", "ask")[3]);
  oc.chats.get("ses_skip")!.form = [];
  oc.tell("form.cancelled", { sessionID: "ses_skip", id: String(last.data.id).split(":")[0] });
  await until("closed", () => of("ses_skip", "ask.done").length === 4);
  assert.deepEqual([of("ses_skip", "ask.done")[3]!.data.by, of("ses_skip", "ask.done")[3]!.data.choice], ["you", null]);
  assert.equal(of("ses_skip", "ask").length, 4, "the step that asked does not ask once more");
});

test("summing up is done when OpenCode says so, and when it fails both say that", async (t) => {
  const { api, oc, of } = await both(t, one("ses_sum"));
  await api("GET", "sessions/ses_sum");
  assert.equal((await api("POST", "sessions/ses_sum/compact", {})).status, 200);
  await until("said", () => of("ses_sum", "notice").some((e) => e.data.summed));
  const lines = of("ses_sum", "notice");
  assert.deepEqual(lines.map((e) => e.data.text), ["Summing up the chat so it can go on.", "The chat so far was summed up, so there is room again."]);
  assert.equal(lines[0]!.data.about, lines[1]!.data.about, "the second line takes the place of the first");
  oc.sums = "failed";
  const no = await api("POST", "sessions/ses_sum/compact", {});
  assert.deepEqual([no.status, no.failed], [200, "Compaction produced no summary"]);
  const said = await until("said too", () => of("ses_sum", "notice").find((e) => e.data.tone === "error"));
  assert.equal(said.data.text, "The chat could not be summed up: its model gave no usable summary. Nothing in it has changed.");
});

test("a chat is found by what he said in it, and one without a name goes by its first words", async (t) => {
  const { api, oc, row } = await both(t, (oc, folder) => {
    oc.chat(folder("garden"), { id: "ses_none", title: "", asked: "Order new price labels for the shop" });
    oc.chat(folder("garden"), { id: "ses_named", title: "Fence", asked: "Paint it white" });
  });
  assert.equal(row("ses_none")!.title, "Order new price labels for the shop");
  const find = async (q: string) => (await api("GET", "search/runs?q=" + q)).results.filter((r: any) => r.kind === "You").map((r: any) => [r.sessionId, r.snippet]);
  assert.deepEqual(await find("labels"), [["ses_none", "Order new price labels for the shop"]]);
  assert.deepEqual(await find("gate"), []);
  oc.says("ses_named", "And now the gate");
  await oc.rests("ses_named");
  await until("the newer words too", async () => (await find("gate")).length === 1);
});

test("the same chats are marked as new as in OpenCode, also one he began there and left", async (t) => {
  const { row } = await both(t, (oc, folder) => {
    const at = folder("garden"), now = Date.now();
    oc.chat(at, { id: "ses_left", asked: "x", time: { viewed: undefined } });
    oc.chat(at, { id: "ses_seen", asked: "x" });
    oc.chat(at, { id: "ses_since", asked: "x", time: { viewed: now - DAY } });
  });
  assert.deepEqual(["ses_left", "ses_seen", "ses_since"].map((id) => Boolean(row(id)!.unseen)), [true, false, true]);
});

test("a helper stands with the request that sent it out, and can be stopped by itself", async (t) => {
  const { api, oc, of, folder } = await both(t, one("ses_boss"));
  await api("GET", "sessions/ses_boss");
  oc.says("ses_boss", "Get help");
  const begun = await until("it works", () => of("ses_boss", "turn.started")[0]);
  await pause(20);
  const helper = oc.chat(folder("garden"), { parentID: "ses_boss", title: "Cut the hedge", time: { created: Date.now() } });
  oc.works(helper);
  await oc.rests("ses_boss");
  oc.says("ses_boss", "Something else");
  await until("the next request", () => of("ses_boss", "turn.started").length === 2);
  oc.tell("session.created", { sessionID: helper });
  const seen = await until("heard of late", () => of("ses_boss", "helper")[0]);
  assert.deepEqual([seen.data.turnId, seen.data.stops], [begun.data.turnId, true]);
  assert.equal((await api("POST", "sessions/ses_boss/stop-helper", { id: helper })).status, 200);
  await until("stopped", () => of("ses_boss", "helper").at(-1)!.data.state === "stopped");
  assert.ok(oc.active.has("ses_boss"), "the chat itself goes on");
  assert.equal((await api("POST", "sessions/ses_boss/stop-helper", { id: "ses_other" })).status, 404);
});

test("the boxes of its run page and its last check are in the chat, as in the panel in OpenCode", async (t) => {
  const runs = path.join(os.homedir(), "Work", "vault", "runs");
  fs.mkdirSync(runs, { recursive: true });
  t.after(() => fs.rmSync(path.join(os.homedir(), "Work"), { recursive: true, force: true }));
  const page = (done: string) => fs.writeFileSync(path.join(runs, "garden.md"), "State: open · Session: \`ses_page12345\`\n- [x] the fence\n- [" + done + "] the gate\n");
  page(" ");
  const { api, oc, of } = await both(t, one("ses_page12345"));
  await api("GET", "sessions/ses_page12345");
  await until("its boxes", () => of("ses_page12345", "plan").length || api("GET", "sessions/ses_page12345").then((p) => p.events.some((e: any) => e.type === "plan")));
  oc.says("ses_page12345", "Go on");
  page("x");
  await oc.writes("ses_page12345", "", [{ name: "shell", input: { command: "npm test" }, text: "12 passed", metadata: { exit: 0 } }]);
  await oc.rests("ses_page12345");
  const check = await until("the check", () => of("ses_page12345", "last.check")[0]);
  assert.deepEqual(check.data, { command: "npm test", verdict: "passed", detail: "12 passed" });
  const plan = await until("both done", () => of("ses_page12345", "plan").find((e) => (e.data.steps as any[]).every((s) => s.state === "done")));
  assert.deepEqual((plan.data.steps as any[]).map((s) => s.text), ["the fence", "the gate"]);
});
