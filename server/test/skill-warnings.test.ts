import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseSkillDiscoveryWarning } from "../src/skill-warnings.ts";
import { fixture, skip, type Fixture } from "./run-harness.ts";

const BROKEN = 'skill discovery warning: candidate "/home/tester/.agents/skills/omarchy" was skipped because its linked skill directory could not be resolved to an authorized readable directory; repair or remove the link, or authorize its external location, then reload skills; candidate "/home/tester/.agents/skills/omarchy-make-app" was skipped because its linked skill directory could not be resolved to an authorized readable directory; repair or remove the link, or authorize its external location, then reload skills; see "/tmp/fx.log" for details';
const REAL = 'skill discovery warning: candidate "/home/tester/.agents/skills/real-skill" was skipped because SKILL.md could not be read; see "/tmp/fx.log" for details';

const warn = (f: Fixture, text: string) => f.go({ do: [{ say: text }] });
const raw = (f: Fixture) => f.events.filter((e) => e.type === "message.delta" && /skill discovery warning/i.test(String(e.data.text)));
const notices = (f: Fixture) => f.events.filter((e) => e.type === "notice" && /Broken skill link/i.test(String(e.data.text)));

test("a broken skill link is reported once, in plain words, across turns, runs and restarts", { skip }, async (t) => {
  const f = await fixture(t);
  await warn(f, BROKEN);
  await warn(f, BROKEN);
  assert.equal(notices(f).length, 1);
  assert.match(String(notices(f)[0].data.text), /^Broken skill links: \/home\/tester\/\.agents\/skills\/omarchy, \/home\/tester\/\.agents\/skills\/omarchy-make-app\./);
  assert.equal(raw(f).length, 0, "the raw diagnostic is not shown");
  const stored = JSON.parse(fs.readFileSync(path.join(f.data, "skill-warnings.json"), "utf8"));
  assert.equal(stored.length, 2);

  await f.runs.dispose();
  const { runs } = f.make();
  const seen: string[] = [];
  runs.subscribe((e) => seen.push(e.type + " " + String(e.data.text ?? "")));
  const { session } = await runs.create(f.projectId);
  await runs.prompt(session.id, f.script({ do: [{ say: BROKEN }] }));
  await f.until(() => seen.some((l) => l.startsWith("turn.ended")), "second daemon turn");
  assert.ok(!seen.some((l) => /Broken skill link|skill discovery warning/i.test(l) && !l.startsWith("user.message")));
});

test("real skill loading errors are not hidden", { skip }, async (t) => {
  const f = await fixture(t);
  await warn(f, REAL);
  await warn(f, REAL);
  assert.equal(raw(f).length, 2);
  assert.equal(notices(f).length, 0);
});

test("skill warning parser separates broken links from real loading errors", () => {
  const mixed = parseSkillDiscoveryWarning(
    'skill discovery warning: candidate "/a/broken" was skipped because its linked skill directory could not be resolved to an authorized readable directory; candidate "/a/real" was skipped because SKILL.md is invalid',
  );
  assert.deepEqual(mixed, { brokenLinks: ["/a/broken"], hasRealErrors: true });
  assert.equal(parseSkillDiscoveryWarning("normal agent message"), null);
});
