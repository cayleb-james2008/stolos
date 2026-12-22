// A run on his own Claude Code. Claude Code is a stand-in here, and so is the Claude folder it is signed in from.
import fs from "node:fs";
import path from "node:path";
import { fixture } from "./run-harness.ts";

export const FAKE_CLAUDE = path.join(import.meta.dirname, "fixtures", "fake-claude.mjs");
type Test = { after: (fn: () => unknown) => void };

/** Sets what `findClaude` and `claudeHome` look at, and puts it back afterwards. */
export function useClaude(t: Test, env: Record<string, string | undefined>): void {
  const before = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  const set = (values: Record<string, string | undefined>) => {
    for (const [name, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
  set(env);
  t.after(() => set(before));
}

export async function claudeRun(t: Test, opts: Parameters<typeof fixture>[1] = {}) {
  const f = await fixture(t, opts);
  const login = path.join(f.root, "his-claude");
  const his = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(login, file)), { recursive: true });
    fs.writeFileSync(path.join(login, file), text);
  };
  his(".signed-in", "sign-in 1");
  his("history.jsonl", "what he said elsewhere");
  his("projects/other/talk.jsonl", "another conversation");
  his("skills/mine/SKILL.md", "---\nname: mine\ndescription: his own\n---\nDo it.\n");
  useClaude(t, { STOLOS_CLAUDE: FAKE_CLAUDE, CLAUDE_CONFIG_DIR: login });
  f.store.updateSession(f.id, { connection: "claude", model: "haiku" });
  const cards = () => f.of("tool.update").map((e) => e.tool).filter((tool) => tool.status === "completed" || tool.status === "failed");
  const said = () => f.of("message.delta").filter((e) => e.role === "agent").map((e) => e.text).join("");
  /** Lets its engine go, as a run does that has been quiet for a while. */
  const rest = () => (f.runs as any).runs.get(f.id).sleep();
  return { ...f, login, own: path.join(f.data, "claude", f.id), cards, said, rest };
}
