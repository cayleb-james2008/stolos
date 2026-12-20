import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import type { FleetEvent } from "../src/types.ts";

const repo = path.resolve(import.meta.dirname, "../..");
const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-acp-honesty-"));
  const projectDir = path.join(dir, "project");
  fs.mkdirSync(projectDir);
  const store = new Store(path.join(dir, "data"));
  store.load();
  const engine = new Engine({ store, fxPath: FAKE_FX });
  const events: FleetEvent[] = [];
  const waiting: Array<{ pred: (e: FleetEvent) => boolean; resolve: (e: FleetEvent) => void; timer: NodeJS.Timeout }> = [];
  engine.subscribe((e) => {
    events.push(e);
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (waiting[i].pred(e)) {
        clearTimeout(waiting[i].timer);
        waiting[i].resolve(e);
        waiting.splice(i, 1);
      }
    }
  });
  const project = store.addProject(projectDir);
  const next = (pred: (e: FleetEvent) => boolean, label: string, timeout = 8000) =>
    new Promise<FleetEvent>((resolve, reject) => {
      const existing = events.find(pred);
      if (existing) {
        resolve(existing);
        return;
      }
      const timer = setTimeout(() => reject(new Error("timed out waiting for " + label)), timeout);
      waiting.push({ pred, resolve, timer });
    });
  const unknownNotices = (list: FleetEvent[], sessionId?: string) =>
    list.filter(
      (e) =>
        e.type === "notice" &&
        (!sessionId || e.sessionId === sessionId) &&
        /unknown acp session\/update variant/i.test(String(e.data.text || "")),
    );
  return { dir, projectDir, store, engine, events, next, project, unknownNotices };
}

test("unknown session/update variant emits one visible notice with its name and a known variant emits none", async () => {
  const t = setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    const turn = await t.engine.prompt(session.id, "/unknown-update");
    await t.next((e) => e.type === "turn.ended" && e.data.turnId === turn.turnId, "unknown update turn end");

    const live = t.unknownNotices(t.events, session.id);
    assert.equal(live.length, 2, "one notice for each unknown variant, not one per update");
    assert.equal(live.every((e) => e.data.tone === "warn"), true, "unknown update notices use warn tone");
    const texts = live.map((e) => String(e.data.text));
    assert.ok(texts.some((text) => text.includes("future_widget_update")), "first unknown variant is named");
    assert.ok(texts.some((text) => text.includes("another_future_update")), "second unknown variant is named");
    assert.equal(live.some((e) => String(e.data.text).includes("agent_message_chunk")), false, "known variant produces no unknown-variant notice");
    assert.ok(
      t.events.some(
        (e) =>
          e.type === "message.delta" &&
          e.data.role === "agent" &&
          String(e.data.text || "").includes("known update ok"),
      ),
      "known agent_message_chunk still reaches the transcript path",
    );

    const persisted = t.unknownNotices(t.store.readEvents(session.id));
    assert.equal(persisted.length, 2, "the notices persist in the session event log for replay");
    assert.ok(persisted.some((e) => String(e.data.text).includes("future_widget_update")));
    assert.ok(persisted.some((e) => String(e.data.text).includes("another_future_update")));
  } finally {
    await t.engine.dispose();
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("repeated unknown updates in one runtime episode do not spam notices and a new runtime episode shows one again", async () => {
  const t = setup();
  try {
    const { session } = await t.engine.createSession(t.project.id);
    const first = await t.engine.prompt(session.id, "/unknown-update");
    await t.next((e) => e.type === "turn.ended" && e.data.turnId === first.turnId, "first turn end");
    assert.equal(t.unknownNotices(t.events, session.id).length, 2);

    const second = await t.engine.prompt(session.id, "/unknown-update");
    await t.next((e) => e.type === "turn.ended" && e.data.turnId === second.turnId, "second turn end");
    assert.equal(
      t.unknownNotices(t.events, session.id).length,
      2,
      "repeated unknown updates in the same runtime episode do not add notices",
    );

    const { session: fresh } = await t.engine.createSession(t.project.id);
    const third = await t.engine.prompt(fresh.id, "/unknown-update");
    await t.next((e) => e.type === "turn.ended" && e.data.turnId === third.turnId, "fresh turn end");
    assert.equal(t.unknownNotices(t.events, fresh.id).length, 2, "a new runtime episode shows one notice per variant again");
    assert.equal(t.unknownNotices(t.store.readEvents(fresh.id)).length, 2, "the fresh episode notices persist");
  } finally {
    await t.engine.dispose();
    fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test("right rail has no delegate count and states solo runs", () => {
  const source = fs.readFileSync(path.join(repo, "web/src/ide/RightRail.tsx"), "utf8");
  const solo = "Solo run. Stolos runs one agent per run and does not create subagents.";
  const rendered = source.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
  assert.ok(rendered.includes(solo), "RightRail shows the solo-run line");
  assert.match(source, /aria-label="Skills"/);
  assert.doesNotMatch(source, /aria-label="Skills and delegates"|Delegates:|Skills and delegates/);
  assert.doesNotMatch(source, /\bdelegates\b|spawn_agent|subagent\|delegate/i, "delegate label heuristic and list are gone");
});
