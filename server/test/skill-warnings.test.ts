import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Store } from "../src/store.ts";
import { Engine } from "../src/engine.ts";
import { setupContractEngine, runTurnWithApprovals } from "./contract-harness.ts";
import { parseSkillDiscoveryWarning } from "../src/skill-warnings.ts";
import type { FleetEvent } from "../src/types.ts";

const FAKE_FX = path.join(import.meta.dirname, "fixtures", "fake-fx.mjs");

function warningEvents(events: FleetEvent[]): FleetEvent[] {
  return events.filter((e) => e.type === "message.delta" && /skill discovery warning/i.test(String(e.data?.text || "")));
}

function noticeEvents(events: FleetEvent[]): FleetEvent[] {
  return events.filter((e) => e.type === "notice" && /Broken skill link/i.test(String(e.data?.text || "")));
}

async function promptAndWait(engine: Engine, events: FleetEvent[], sessionId: string, text: string): Promise<void> {
  const { turnId } = await engine.prompt(sessionId, text);
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (events.some((e) => e.type === "gate" && e.data.turnId === turnId)) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("turn did not finish: " + text);
}

test("broken skill link warning is reported once in plain words across turns and runs", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    await runTurnWithApprovals(h, session.id, "/skill-warning");
    await runTurnWithApprovals(h, session.id, "/skill-warning");
    const { session: second } = await h.engine.createSession(h.project.id);
    await runTurnWithApprovals(h, second.id, "/skill-warning");

    const notices = noticeEvents(h.events);
    assert.equal(notices.length, 1, "one plain warning for broken links, not one per turn or per run");
    const text = String(notices[0].data.text);
    assert.match(text, /^Broken skill links: \/home\/tester\/\.agents\/skills\/omarchy, \/home\/tester\/\.agents\/skills\/omarchy-make-app\./);
    assert.doesNotMatch(text, /candidate|authorized readable directory/);
    assert.equal(warningEvents(h.events).length, 0, "the raw fx diagnostic wall is not shown");

    const stored = JSON.parse(fs.readFileSync(path.join(h.store.dir, "skill-warnings.json"), "utf8"));
    assert.deepEqual(stored.sort(), [
      "/home/tester/.agents/skills/omarchy",
      "/home/tester/.agents/skills/omarchy-make-app",
    ]);
  } finally {
    h.cleanup();
  }
});

test("real skill loading errors are not hidden", async () => {
  const h = setupContractEngine();
  try {
    const { session } = await h.engine.createSession(h.project.id);
    await runTurnWithApprovals(h, session.id, "/skill-warning-error");
    await runTurnWithApprovals(h, session.id, "/skill-warning-error");

    const raw = warningEvents(h.events);
    assert.equal(raw.length, 2, "a real loading error stays visible on every turn");
    assert.match(String(raw[0].data.text), /SKILL\.md could not be read/);
    assert.equal(noticeEvents(h.events).length, 0);
  } finally {
    h.cleanup();
  }
});

test("broken skill link warning stays silent after an engine reload", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-skill-reload-"));
  const projectDir = path.join(dir, "project");
  const dataDir = path.join(dir, "data");
  fs.mkdirSync(projectDir);
  try {
    const store1 = new Store(dataDir);
    store1.load();
    const engine1 = new Engine({ store: store1, fxPath: FAKE_FX });
    const events1: FleetEvent[] = [];
    engine1.subscribe((e) => events1.push(e));
    try {
      const project = store1.addProject(projectDir);
      const { session } = await engine1.createSession(project.id);
      await promptAndWait(engine1, events1, session.id, "/skill-warning");
      assert.equal(noticeEvents(events1).length, 1);
    } finally {
      engine1.dispose();
    }

    const store2 = new Store(dataDir);
    store2.load();
    const engine2 = new Engine({ store: store2, fxPath: FAKE_FX });
    const events2: FleetEvent[] = [];
    engine2.subscribe((e) => events2.push(e));
    try {
      const project = store2.listProjects()[0];
      const { session } = await engine2.createSession(project.id);
      await promptAndWait(engine2, events2, session.id, "/skill-warning");
      assert.equal(noticeEvents(events2).length, 0, "reload does not repeat a known broken link");
      assert.equal(warningEvents(events2).length, 0);
    } finally {
      engine2.dispose();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("skill warning parser separates broken links from real loading errors", () => {
  const mixed = parseSkillDiscoveryWarning(
    'skill discovery warning: candidate "/a/broken" was skipped because its linked skill directory could not be resolved to an authorized readable directory; candidate "/a/real" was skipped because SKILL.md is invalid',
  );
  assert.deepEqual(mixed, { brokenLinks: ["/a/broken"], hasRealErrors: true });
  assert.equal(parseSkillDiscoveryWarning("normal agent message"), null);
});
