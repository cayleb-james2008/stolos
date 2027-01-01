// OpenCode closed, back again, or restarted in the middle of work; and chats longer than one screen.
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { OpenCodeService } from "../src/opencode/service.ts";
import { Runs } from "../src/run/runs.ts";
import { both, until } from "./opencode-kit.ts";

test("OpenCode closed: the list stays, a chat says why it does not open, and all is back with it", async (t) => {
  const { api, oc, row, runs, seen } = await both(t, (oc, folder) => {
    oc.chat(folder("garden"), { id: "ses_a", asked: "first" });
    oc.chat(folder("garden"), { id: "ses_b", asked: "x" });
  });
  await api("GET", "sessions/ses_a");
  await oc.stop();
  await until("noticed", () => !runs.chats!.here);
  assert.ok(row("ses_a") && row("ses_b"));
  const closed = await api("GET", "sessions/ses_a");
  assert.equal(closed.status, 503);
  assert.match(closed.error, /OpenCode is not running/);
  assert.equal((await api("POST", "sessions/ses_a/prompt", { text: "hello" })).status, 503, "his words are not lost in silence");
  oc.chats.delete("ses_b");
  oc.keep("ses_a", { type: "user", text: "typed while Stolos could not see" });
  const before = seen.length;
  await oc.start();
  await until("back", () => seen.slice(before).some((e) => e.type === "run.reload" && e.sessionId === "ses_a"));
  assert.equal(row("ses_b"), undefined, "what was deleted there is gone");
  const page = await api("GET", "sessions/ses_a");
  assert.deepEqual(page.events.filter((e: any) => e.type === "user.message").map((e: any) => e.data.text), ["first", "typed while Stolos could not see"]);
});

test("Stolos restarts while a chat works: it works on, and its end shows", async (t) => {
  const { oc, store, runs, folder } = await both(t, (oc, folder) => void oc.chat(folder("garden"), { id: "ses_w", asked: "x" }));
  oc.says("ses_w", "A long one");
  await until("it works", () => store.getSession("ses_w")!.status === "running");
  await runs.dispose();
  const again = new Runs({ store, fxPath: path.join(folder("garden"), "no-fx"), openCode: new OpenCodeService({ STOLOS_OPENCODE_SERVICE: oc.file }) });
  assert.equal(store.getSession("ses_w")!.status, "idle", "nothing is known of it yet");
  await until("seen again", () => store.getSession("ses_w")!.status === "running");
  const talk = await again.chats!.show("ses_w");
  assert.equal(talk.working, true);
  await oc.writes("ses_w", "Done after all.");
  await oc.rests("ses_w");
  await until("its end", () => !talk.working);
  assert.equal(talk.log.filter((e) => e.type === "turn.ended").length, 2);
  await again.dispose();
  store.saveNow();
});

test("a long chat opens at its newest requests, and the older ones come in order, each once", async (t) => {
  const { api } = await both(t, (oc, folder) => {
    oc.chat(folder("garden"), { id: "ses_long", asked: "request 0" });
    for (let i = 1; i < 60; i++) {
      oc.keep("ses_long", { type: "user", text: "request " + i });
      oc.keep("ses_long", { type: "assistant", content: [{ type: "text", text: "answer " + i }], finish: "stop" });
      oc.keep("ses_long", { type: "idle", outcome: "succeeded" });
    }
  });
  let page = await api("GET", "sessions/ses_long");
  const asked = (events: any[]) => events.filter((e) => e.type === "user.message").map((e) => Number(e.data.text.split(" ")[1]));
  let all = page.events;
  assert.equal(asked(all).at(-1), 59);
  assert.ok(asked(all).length < 30, "not all at once");
  for (let i = 0; i < 20 && page.paging.hasEarlier; i++) {
    page = await api("GET", "sessions/ses_long/events?before=" + all[0].seq);
    all = [...page.events, ...all];
  }
  assert.deepEqual(asked(all), Array.from({ length: 60 }, (_, i) => i));
  assert.ok(all.every((e: any, i: number) => !i || e.seq > all[i - 1].seq));
});

test("a request with no end in sight is cut, and its clock counts from when it began", async (t) => {
  const began = Date.now() - 3_600_000;
  const { api } = await both(t, (oc, folder) => {
    oc.chat(folder("garden"), { id: "ses_big", asked: "x", time: { busy: began } });
    oc.chats.get("ses_big")!.messages.length = 0;
    oc.keep("ses_big", { type: "user", text: "all of it", time: { created: began } });
    for (let i = 0; i < 300; i++) oc.keep("ses_big", { type: "assistant", content: [{ type: "text", text: "step " + i }], finish: "tool-calls" });
    oc.active.add("ses_big");
  });
  const page = await api("GET", "sessions/ses_big");
  assert.equal(page.paging.hasEarlier, true);
  assert.equal(page.events.filter((e: any) => e.type === "turn.started")[0].at, began);
});

test("going back to before a message in OpenCode takes what follows off the screen here", async (t) => {
  let second = "";
  const { api, oc, of } = await both(t, (oc, folder) => {
    oc.chat(folder("garden"), { id: "ses_back", asked: "one" });
    second = oc.keep("ses_back", { type: "user", text: "two" }).id;
    oc.keep("ses_back", { type: "assistant", content: [{ type: "text", text: "no" }], finish: "stop" });
  });
  const asked = async () => (await api("GET", "sessions/ses_back")).events.filter((e: any) => e.type === "user.message").map((e: any) => e.data.text);
  assert.deepEqual(await asked(), ["one", "two"]);
  oc.chats.get("ses_back")!.rec.revert = { messageID: second };
  oc.tell("session.revert.staged", { sessionID: "ses_back" });
  await until("read again", () => of("ses_back", "run.reload").length);
  assert.deepEqual(await asked(), ["one"]);
});

test("its password goes to this computer only, and a trial Stolos leaves his chats alone", async (t) => {
  const { dir } = await both(t);
  const file = path.join(dir, "elsewhere.json");
  for (const url of ["http://192.168.1.5:80", "https://127.0.0.1:80", "http://127.0.0.1.example.com"]) {
    fs.writeFileSync(file, JSON.stringify({ url, password: "secret" }));
    await assert.rejects(new OpenCodeService({ STOLOS_OPENCODE_SERVICE: file }).call("GET", "session"), /not running/);
  }
  assert.equal(new OpenCodeService({ STOLOS_OPENCODE_SERVICE: "off" }).wanted, false);
  assert.equal(new OpenCodeService({ FLEET_IDE_DATA: dir }).wanted, false);
  assert.equal(new OpenCodeService({}).wanted, true);
});

test("OpenCode is started with its own command, outside Stolos's service, and not again and again", async (t) => {
  const { dir } = await both(t);
  const log = path.join(dir, "shell.log"), program = path.join(dir, "it's here", "opencode");
  fs.mkdirSync(path.dirname(program));
  fs.writeFileSync(program, "#!/bin/sh\n", { mode: 0o755 });
  // A shell that writes down what it is told and has no systemd.
  fs.writeFileSync(path.join(dir, "sh"), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\ncase "$*" in *systemd-run*) exit 1;; esac\n`, { mode: 0o755 });
  const service = new OpenCodeService({ STOLOS_OPENCODE_SERVICE: path.join(dir, "none.json"), FLEET_IDE_OPENCODE: program, SHELL: path.join(dir, "sh") });
  assert.equal(service.wake(), true);
  assert.equal(service.wake(), true);
  const said = await until("both tries", () => fs.existsSync(log) && fs.readFileSync(log, "utf8").trim().split("\n").length === 2 && fs.readFileSync(log, "utf8").trim().split("\n"));
  const command = "'" + program.replace("'", "'\\''") + "' service start";
  assert.deepEqual(said, ["-lc systemd-run --user --scope --quiet --collect " + command, "-lc " + command]);
  assert.equal(new OpenCodeService({ STOLOS_OPENCODE_SERVICE: path.join(dir, "none.json"), PATH: dir + "/nowhere", HOME: dir }).wake(), false, "nothing to start");
});