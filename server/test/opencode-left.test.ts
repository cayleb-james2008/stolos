// What is not finished is never shown as done, what he said no to is no fault of the work, and no request gets what
// another one did.
import test from "node:test";
import assert from "node:assert/strict";
import { both, DAY, pause, until, type FakeOpenCode } from "./opencode-kit.ts";

const patch = "Index: a.md\n===\n--- a.md\n+++ a.md\n@@ -1,2 +1,2 @@\n # A\n-old\n+new\n";
const files = [{ file: "a.md", patch, status: "modified", additions: 1, deletions: 1 }];
const one = (id: string) => (oc: FakeOpenCode, folder: (name: string) => string) => void oc.chat(folder("garden"), { id, asked: "x" });
const check = (exit: number) => ({ name: "shell", input: { command: "npm test" }, text: exit ? "1 failed" : "12 passed", metadata: { exit } });

test("what was stopped, broke off or has a failing check says so in the list, and nothing else does", async (t) => {
  const { row, oc, of } = await both(t, (oc, folder) => {
    const at = folder("garden"), old = Date.now() - 3 * DAY;
    const add = (id: string, outcome: string, time: object = {}) => {
      oc.chat(at, { id, title: id, asked: "x", time });
      oc.chats.get(id)!.rec.outcome = outcome;
    };
    /** A step of its first request. */
    const ran = (id: string) => {
      const { messages } = oc.chats.get(id)!;
      oc.keep(id, { type: "assistant", content: [{ type: "tool", id: "c", name: "shell", state: { status: "completed", input: { command: "npm test" }, metadata: { exit: 1 }, content: [{ type: "text", text: "1 failed" }] } }], finish: "tool-calls" });
      messages.splice(1, 0, messages.pop()!);
    };
    add("ses_done", "succeeded");
    add("ses_fails", "succeeded");
    ran("ses_fails");
    add("ses_later", "succeeded");
    ran("ses_later");
    for (const m of [{ type: "user", text: "Something else" }, { type: "assistant", content: [{ type: "text", text: "Yes." }], finish: "stop" }, { type: "idle", outcome: "succeeded" }]) oc.keep("ses_later", m);
    add("ses_stopped", "interrupted");
    add("ses_broke", "failed");
    add("ses_old", "interrupted", { updated: old, busy: old, idle: old, viewed: old });
    add("ses_program", "interrupted", { viewed: undefined });
  });
  await until("read", () => row("ses_fails")!.left && row("ses_later")!.left);
  assert.deepEqual(Object.fromEntries(["done", "fails", "later", "stopped", "broke", "old", "program"].map((name) => [name, row("ses_" + name)!.left])),
    { done: undefined, fails: "a check fails", later: "a check fails", stopped: "stopped", broke: "stopped with an error", old: undefined, program: undefined });

  oc.says("ses_fails", "Mend it");
  await until("it works, so nothing is said of the last time", () => row("ses_fails")!.status === "running" && !row("ses_fails")!.left);
  await oc.writes("ses_fails", "", [check(0)]);
  await oc.writes("ses_fails", "Mended.");
  await oc.rests("ses_fails");
  await until("done", () => row("ses_fails")!.status === "idle");
  assert.equal(row("ses_fails")!.left, undefined);

  const from = of("ses_done", "session.updated").length;
  oc.says("ses_done", "Change it");
  await oc.writes("ses_done", "", [check(1)]);
  await oc.writes("ses_done", "One test still fails.");
  await oc.rests("ses_done");
  await until("not done", () => row("ses_done")!.left === "a check fails");
  const rows = of("ses_done", "session.updated").slice(from).map((e) => e.data.session as any);
  assert.deepEqual(rows.filter((s) => s.status === "idle" && !s.left), [], "it was not called done for a moment either");
});

test("the change it wants to make is on the card, and his no with a reason is no failure", async (t) => {
  const { api, oc, of } = await both(t, one("ses_no"));
  await api("GET", "sessions/ses_no");
  oc.says("ses_no", "Change the page");
  oc.asks("ses_no", "permission", { action: "edit", resources: ["a.md"], metadata: { files } });
  const ask = await until("it asks", () => of("ses_no", "ask")[0]), diff = ask.data.diff as any;
  assert.deepEqual([ask.data.title, ask.data.detail, diff.path, diff.lines.filter((l: any) => l.t !== "hunk").map((l: any) => l.t + " " + l.text)], ["May it change this?", undefined, "a.md", ["ctx # A", "del old", "add new"]]);
  await api("POST", "sessions/ses_no/answer", { id: ask.data.id, choice: "reply", text: "use the other page" });
  const said = oc.got.at(-1)!.body;
  assert.deepEqual(said, { decision: "reject", message: "I said no to this. use the other page" });
  const step = (id: string, state: object) => {
    const m = oc.keep("ses_no", { type: "assistant", content: [{ type: "tool", id, name: "edit", state: { status: "error", input: { path: "/x/a.md" }, ...state }, time: { created: Date.now(), completed: Date.now() } }], finish: "tool-calls" });
    oc.tell("session.tool.failed", { sessionID: "ses_no", assistantMessageID: m.id });
    return until("the step", () => of("ses_no", "tool.call").find((e) => (e.data.tool as any).toolCallId === id)).then((e) => e.data.tool as any);
  };
  const no = await step("call_no", { error: { message: said.message } });
  assert.deepEqual([no.refused, no.content], [true, [{ type: "text", text: "use the other page" }]]);
  const broke = await step("call_broke", { error: { message: "a.md is not there" } });
  assert.deepEqual([broke.refused, broke.status], [undefined, "failed"]);
});

test("what one request changed is not credited to the next", async (t) => {
  const { api, oc, of } = await both(t, one("ses_two"));
  await api("GET", "sessions/ses_two");
  const first = oc.says("ses_two", "Change the page");
  await oc.writes("ses_two", "", [{ name: "edit", input: { path: "a.md" }, metadata: { files } }]);
  await oc.writes("ses_two", "Changed.");
  await oc.rests("ses_two");
  await until("the end", () => of("ses_two", "turn.ended").length === 1);
  oc.says("ses_two", "Just look at it");
  await oc.writes("ses_two", "Looked.");
  await oc.rests("ses_two");
  await until("the second end", () => of("ses_two", "turn.ended").length === 2);
  await pause(300);
  assert.deepEqual([...new Set(of("ses_two", "changes").map((e) => e.data.turnId))], [first]);
});

test("all helpers stop at one button, and the chat does not take their work up by itself", async (t) => {
  const { api, oc, of, folder, row } = await both(t, one("ses_crew"));
  await api("GET", "sessions/ses_crew");
  oc.says("ses_crew", "Get help");
  const helpers = ["Hedge", "Gate"].map((title) => oc.chat(folder("garden"), { parentID: "ses_crew", title, time: { created: Date.now() } }));
  for (const h of helpers) {
    oc.tell("session.created", { sessionID: h });
    oc.works(h);
  }
  await oc.rests("ses_crew");
  const state = (h: string) => of("ses_crew", "helper").findLast((e) => e.data.id === h)?.data.state;
  await until("both are at work", () => helpers.every((h) => state(h) === "working") && row("ses_crew")!.status === "running");
  await pause(200);
  assert.equal((await api("POST", "sessions/ses_crew/stop-helpers", {})).status, 200);
  await until("both stopped", () => helpers.every((h) => state(h) === "stopped"));
  // OpenCode tells the chat of it, which gets it to work again.
  oc.works("ses_crew");
  await until("it rests again", () => !oc.active.has("ses_crew"));
  assert.equal(oc.got.at(-1)!.at, "ses_crew/interrupt");
  await until("the list says so", () => row("ses_crew")!.status === "idle" && row("ses_crew")!.left === "stopped");
  await api("POST", "sessions/ses_crew/prompt", { text: "Do it alone then" });
  await pause(150);
  assert.ok(oc.active.has("ses_crew"), "what he says himself is taken up");
});

test("a place found by his words names the message, and begins shortly before them", async (t) => {
  const long = "First of all please have a good look at everything there is in the garden and then paint the gate a dark green";
  const { api, oc } = await both(t, (oc, folder) => void oc.chat(folder("garden"), { id: "ses_find", asked: long }));
  const [hit] = (await api("GET", "search/runs?q=dark%20green")).results.filter((r: any) => r.sessionId === "ses_find");
  assert.deepEqual([hit.message, hit.snippet], [oc.chats.get("ses_find")!.messages[0].id, "…paint the gate a dark green"]);
});
