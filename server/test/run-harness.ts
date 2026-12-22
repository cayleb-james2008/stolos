// Real Runs, real box, real snapshots and checks; only fx and the model services are stand-ins.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Store } from "../src/store.ts";
import { Runs, type RunsOptions } from "../src/run/runs.ts";
import { boxStatus } from "../src/box.ts";
import type { FleetEvent } from "../src/types.ts";

// Never his own notes: runs in tests get an empty vault and no Fleet.
export const VAULT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "r-vault-")));
process.env.FLEET_IDE_VAULT = VAULT;
process.env.FLEET_IDE_FLEET_REPO = path.join(VAULT, "no-fleet");
process.on("exit", () => fs.rmSync(VAULT, { recursive: true, force: true }));

export const FAKE = path.join(import.meta.dirname, "fixtures", "fake-acp.mjs");
export const BOXED = boxStatus().ready;
export const skip = BOXED ? false : "the sealed box cannot start on this computer";

const TEST = `import test from "node:test";
import assert from "node:assert";
import { value } from "./value.js";
test("value is good", () => assert.equal(value, "good"));
`;

export type Fixture = Awaited<ReturnType<typeof fixture>>;

export async function fixture(t: { after: (fn: () => unknown) => void }, opts: Partial<RunsOptions> & { value?: string; flags?: string[] } = {}) {
  const { value = "good", flags = [], ...runOptions } = opts;
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "r-")));
  const project = path.join(root, "p");
  const data = path.join(root, "d");
  fs.mkdirSync(path.join(project, ".fake-fx"), { recursive: true });
  const put = (file: string, content: string) => fs.writeFileSync(path.join(project, file), content);
  put("package.json", JSON.stringify({ type: "module", scripts: { test: "node --test" } }));
  put("value.js", `export const value = "${value}";\n`);
  put("value.test.js", TEST);
  put(".gitignore", ".fake-fx/\n");
  for (const name of flags) put(".fake-fx/" + name, "");
  execFileSync("git", ["init", "-q"], { cwd: project });

  const open: Runs[] = [];
  const make = () => {
    const store = new Store(data);
    store.load();
    const runs = new Runs({ store, fxPath: FAKE, fxHome: path.join(project, ".fake-fx", "home"), idleMs: 0, cancelGraceMs: 2000, ...runOptions });
    open.push(runs);
    return { store, runs };
  };
  const { store, runs } = make();
  t.after(async () => {
    for (const r of open) await r.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const projectRec = store.addProject(project);
  const events: FleetEvent[] = [];
  runs.subscribe((ev) => events.push(ev));
  const { session } = await runs.create(projectRec.id);
  const id = session.id;

  const read = (file: string) => fs.readFileSync(path.join(project, file), "utf8");
  const notes = (kind?: string): any[] => {
    try {
      const all = read(".fake-fx/log.jsonl").trim().split("\n").map((l) => JSON.parse(l));
      return kind ? all.filter((n) => n.kind === kind) : all;
    } catch {
      return [];
    }
  };
  const of = (type: string): any[] => events.filter((e) => e.type === type && e.sessionId === id).map((e) => e.data);

  async function until<T>(find: () => T, label: string, ms = 40_000): Promise<NonNullable<T>> {
    const end = Date.now() + ms;
    for (;;) {
      const found = find();
      if (found) return found as NonNullable<T>;
      if (Date.now() > end) assert.fail("timed out waiting for " + label + "\n" + events.map((e) => e.type + " " + JSON.stringify(e.data).slice(0, 160)).join("\n") + "\n" + JSON.stringify(notes("error")));
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  const script = (body: Record<string, unknown>) => "go " + JSON.stringify(body);

  /** Send one scripted prompt and wait for the turn to end. */
  async function go(body: Record<string, unknown> | string) {
    const ended = of("turn.ended").length;
    const { turnId } = await runs.prompt(id, typeof body === "string" ? body : script(body));
    await until(() => of("turn.ended").length > ended, "turn end");
    return { turnId, result: of("result").findLast((r) => r.turnId === turnId), end: of("turn.ended").at(-1) };
  }

  return { root, project, data, store, runs, id, projectId: projectRec.id, events, of, notes, read, put, until, script, go, make };
}

export const bad = 'export const value = "bad";\n';
export const good = 'export const value = "good";\n';
/** A good change of several lines, so that diffs and undo have something to show. */
export const bulk = Array.from({ length: 8 }, (_, i) => `export const part${i} = ${i};\n`).join("");
export const goodEdit = { write: ["value.js", good + bulk] };
