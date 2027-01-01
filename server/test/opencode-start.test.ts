// His first words that do not get there: nothing is left behind, here or in OpenCode, and the next try goes well.
import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { both, pause } from "./opencode-kit.ts";

test("a first message OpenCode refuses leaves no empty chat behind, on either side, and the next one goes", async (t) => {
  const { api, oc, row, folder } = await both(t);
  const { project } = await api("POST", "projects", { path: folder("garden") });
  const { session } = await api("POST", "sessions", { projectId: project.id });
  oc.refuses = "The model is not there";
  const no = await api("POST", "sessions/" + session.id + "/prompt", { text: "Paint the fence" });
  assert.deepEqual([no.status, no.error], [404, "The model is not there"]);
  await pause(300);
  assert.equal(oc.chats.size, 0, "no empty chat in OpenCode");
  const { turns, status, title } = row(session.id)!;
  assert.deepEqual([turns, status, title], [0, "idle", "Untitled run"], "and the run is as it was before");
  oc.refuses = "";
  assert.equal((await api("POST", "sessions/" + session.id + "/prompt", { text: "Paint the fence" })).status, 200);
  await pause(300);
  assert.deepEqual([oc.chats.size, row(session.id)!.title, row(session.id)!.status], [1, "Paint the fence", "running"]);
});

test("a later message OpenCode refuses takes nothing away", async (t) => {
  const { api, oc, row } = await both(t, (oc, folder) => void oc.chat(folder("garden"), { id: "ses_old", title: "The garden", asked: "x" }));
  oc.refuses = "Too long";
  assert.equal((await api("POST", "sessions/ses_old/prompt", { text: "and the gate" })).error, "Too long");
  await pause(200);
  assert.deepEqual([oc.chats.size, row("ses_old")!.title, row("ses_old")!.status], [1, "The garden", "idle"]);
});

test("in a project whose folder is gone nothing starts, and it says so; words that name it go elsewhere", async (t) => {
  const { api, oc, folder } = await both(t);
  const { project } = await api("POST", "projects", { path: folder("garden") });
  const { session } = await api("POST", "sessions", { projectId: project.id });
  assert.equal((await api("GET", "projects/for?text=" + encodeURIComponent("garden: paint the fence"))).project.name, "garden");
  fs.rmSync(folder("garden"), { recursive: true });
  const no = await api("POST", "sessions/" + session.id + "/prompt", { text: "Paint the fence" });
  assert.equal(no.status, 409);
  assert.match(no.error, /^The project folder is gone: ~\/.*garden\./);
  assert.equal(oc.got.length, 0, "OpenCode never heard of it");
  assert.equal((await api("GET", "projects/for?text=" + encodeURIComponent("garden: paint the fence"))).project, null);
});