// The small parts around Claude Code that a whole run does not show well.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { findClaude } from "../src/claude/program.ts";
import { fillFolder, folderOf } from "../src/claude/folder.ts";
import { forClaude, projectRules } from "../src/claude/prompt.ts";
import { withoutTools } from "../src/claude/skills.ts";
import { ClaudeStream } from "../src/claude/stream.ts";
import { resultUpdate, shown } from "../src/claude/tools.ts";
import { handover } from "../src/run/handover.ts";
import type { FleetEvent } from "../src/types.ts";
import { useClaude } from "./claude-kit.ts";

function folder(t: { after: (fn: () => unknown) => void }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-parts-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("a skill loses the tools it allows itself, however they are written", () => {
  const skill = (head: string) => withoutTools("---\n" + head + "\n---\nDo it.\n");
  assert.equal(skill("name: a\nallowed-tools: Bash(*)\ndescription: b"), "---\nname: a\ndescription: b\n---\nDo it.\n");
  assert.equal(skill("name: a\nallowed-tools:\n  - Bash\n- Read\ndescription: b"), "---\nname: a\ndescription: b\n---\nDo it.\n");
  assert.equal(skill("name: a\ndescription: >\n  two\n  lines"), "---\nname: a\ndescription: >\n  two\n  lines\n---\nDo it.\n");
  assert.equal(withoutTools("No head at all."), "No head at all.");
  // Anything that is not plain keys and their values could hide one, so the skill is left out.
  for (const head of ['"allowed\\u002dtools": Bash', "{name: a, allowed-tools: Bash}", "? allowed-tools\n: Bash", "name: a\u0085allowed-tools: Bash", "  name: a\n  allowed-tools: Bash", "\n# a\n name: a\n allowed-tools: Bash", "\uFEFFallowed-tools: Bash", "name: a\n\u00a0allowed-tools: Bash"]) assert.equal(skill(head), null, head);
  assert.match(skill("name: a\ndescription: 10\u00a0km")!, /10\u00a0km/);
  assert.equal(withoutTools("---\nallowed-tools: Bash\n--- x\n"), null);
});

test("Claude's own tools may read nothing in his Claude folder but the skills, also what appears there later", (t) => {
  const dir = folder(t);
  useClaude(t, { CLAUDE_CONFIG_DIR: dir });
  const at = folderOf(path.join(dir, "data"), "run");
  fillFolder(at, { boxed: false, ask: false, rules: null, skills: new Map(), prompt: "", env: [] });
  const { deny } = JSON.parse(fs.readFileSync(path.join(at.config, "settings.json"), "utf8")).permissions;
  const start = "Read(/" + at.login + "/";
  const patterns: string[] = deny.filter((rule: string) => rule.startsWith(start)).map((rule: string) => rule.slice(start.length, -1));
  // Claude Code does not tell capitals apart.
  const denied = (name: string) => patterns.some((pattern) => path.matchesGlob(name.toLowerCase(), pattern));
  for (const name of ["settings.json", "settings.json.tmp", "history.jsonl", ".signed-in", "projects", "sessions", "s", "skill", "skills2", "skills.bak", "CLAUDE.md"]) assert.ok(denied(name), name);
  assert.ok(!denied("skills"));
});

test("only the program itself is started, not a script of that name", (t) => {
  const dir = folder(t);
  fs.writeFileSync(path.join(dir, "claude"), "#!/bin/sh\necho hi\n", { mode: 0o755 });
  useClaude(t, { STOLOS_CLAUDE: undefined, PATH: dir, HOME: dir });
  assert.equal(findClaude(), null);
  fs.mkdirSync(path.join(dir, ".local/bin"), { recursive: true });
  fs.writeFileSync(path.join(dir, ".local/bin/claude"), "\x7fELF and so on", { mode: 0o755 });
  assert.equal(findClaude(), path.join(fs.realpathSync(dir), ".local/bin/claude"));
});

test("the project's rules are given once, and never from outside the project", (t) => {
  const dir = folder(t);
  assert.equal(projectRules(dir), "");
  fs.writeFileSync(path.join(dir, "AGENTS.md"), "Tabs.\n");
  fs.writeFileSync(path.join(dir, "CLAUDE.md"), "@AGENTS.md\n");
  assert.match(projectRules(dir), /AGENTS\.md:\nTabs\.$/);
  fs.writeFileSync(path.join(dir, "CLAUDE.md"), "Be brief.");
  assert.match(projectRules(dir), /Tabs\.\n\nBe brief\.$/);
  fs.rmSync(path.join(dir, "AGENTS.md"));
  fs.rmSync(path.join(dir, "CLAUDE.md"));
  fs.symlinkSync("/etc/hostname", path.join(dir, "AGENTS.md"));
  assert.equal(projectRules(dir), "");
  assert.equal(forClaude("Use mcp_stolos_check."), "Use mcp__stolos__check.");
});

test("what a command did is read from its answer", () => {
  const bash = (content: string, is_error: boolean) => resultUpdate({ id: "1", tool: "Bash", input: {} }, { content, is_error }, null, "/p") as any;
  assert.deepEqual(bash("fine", false).rawOutput, { exit_code: 0 });
  assert.deepEqual(bash("Exit code 3\nbad", true).rawOutput, { exit_code: 3 });
  assert.deepEqual(bash("Exit code 143\nCommand timed out after 2m", true).rawOutput, { timed_out: true });
  assert.equal(bash("The user said no.", true).rawOutput, undefined);
  const wrong = resultUpdate({ id: "1", tool: "Nope", input: {} }, { content: "<tool_use_error>Error: No such tool available: Nope</tool_use_error>", is_error: true }, null, "/p") as any;
  assert.equal(wrong.content[0].content.text, "No such tool available: Nope");
  assert.deepEqual([shown("/p", "/p/a/b.js"), shown("/p", "/other/b.js"), shown("/p", "/p")], ["a/b.js", "/other/b.js", "/p"]);
});

test("he hears once when it is busy or starts to cost money, and not that a sign-in is retried", () => {
  const sent: any[] = [];
  const stream = new ClaudeStream({ project: "/p", emit: (u) => sent.push(u), kept: () => undefined, called: () => undefined });
  const retry = (attempt: number, error: string) => stream.take({ type: "system", subtype: "api_retry", attempt, error });
  retry(1, "overloaded");
  retry(5, "authentication_failed");
  assert.equal(sent.length, 0);
  retry(3, "overloaded");
  retry(4, "overloaded");
  for (let n = 0; n < 2; n++) stream.take({ type: "rate_limit_event", rate_limit_info: { status: "rejected", isUsingOverage: true } });
  assert.deepEqual(sent.map((u) => [u.sessionUpdate, u.text.slice(0, 27)]), [["notice", "Claude is busy. Trying agai"], ["notice", "Your Claude plan is used up"]]);
});

test("a handover holds his words, his answers and what was done, and leaves the oldest out first", () => {
  let seq = 0;
  const ev = (type: string, data: Record<string, unknown>) => ({ seq: ++seq, at: 0, type, sessionId: "s", data }) as unknown as FleetEvent;
  const turn = (text: string, reply: string) => [ev("user.message", { text }), ev("message.delta", { role: "agent", messageId: "m" + seq, text: reply })];
  assert.equal(handover([]), null);
  const told = handover([
    ...turn("Paint it.", "Which colour do you want?"),
    ev("ask", { id: "a", kind: "question", title: "Which colour?", options: [{ id: "c1", label: "Blue" }] }),
    ev("ask.done", { id: "a", choice: "c1" }),
    ev("ask", { id: "b", kind: "command", title: "Run this command?", command: "ls", options: [{ id: "yes", label: "Yes" }] }),
    ev("ask.done", { id: "b", choice: "yes" }),
    ev("tool.update", { tool: { name: "shell", kind: "execute", status: "failed", rawInput: { command: "npm test" } } }),
    ev("turn.steered", { text: "And the door." }),
    ev("result", { line: "Done." }),
  ])!;
  assert.match(told, /The user: Paint it\.\nYou asked: Which colour\?\nThe user: Blue\nThe user, while you worked: And the door\.\nHow it ended: Done\.\nCommands you ran: npm test \(failed\)\nYou: Which colour do you want\?$/);
  const long = handover([...turn("First.", "x".repeat(9000)), ...Array.from({ length: 12 }, (_, n) => turn("Request " + n, "y".repeat(3000))).flat()])!;
  assert.ok(long.length < 30_000, String(long.length));
  assert.match(long, /earlier requests are left out/);
  assert.ok(!long.includes("First.") && long.includes("Request 11"));
});
