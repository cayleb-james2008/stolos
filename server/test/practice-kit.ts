// A project where the agent gets dates wrong until it is told how they are written here.
import fs from "node:fs";
import path from "node:path";
import { fixture } from "./run-harness.ts";
import { Practice } from "../src/practice/practice.ts";
import type { Rule } from "../src/practice/learned.ts";

export const RULE = "Dates in this project are written 31.12.2026";
export const MUST = "The printed due date has the form 31.12.2026";
export const SIMILAR = "please format the date on the invoice too";
export const SIMILAR_MUST = "The printed invoice date has the form 31.12.2026";
/** Each process words the line its own way. */
export const right = { write: ["date.js", 'export const date = "Due 31.12.2026 (worded by $PID)";\n'] };
export const wrong = { write: ["date.js", 'export const date = "Due 2026-12-31";\n'] };

export const answer = (more: Record<string, unknown> = {}) => "```json\n" + JSON.stringify({ rule: RULE, general: false, corrections: [2], must: MUST, ...more }) + "\n```";

export const JUDGE = { match: "What has to be true", do: [{ judge: ["date.js", "31.12.2026"] }] };
export const COACH = { match: "Practice review", do: [{ say: answer() }] };
export const FIX = { match: "like 31.12.2026", do: [right] };
export const WITH_RULE = { match: "format the date", told: RULE, do: [right] };
export const WITHOUT = { match: "format the date", do: [wrong] };
export const BEHAVE = [JUDGE, COACH, FIX, WITH_RULE, WITHOUT];

export const ruleNamed = (id: string, projectId: string | null, text = "A KEPT RULE"): Rule => ({
  id, text, projectId,
  from: { projectId: projectId ?? "p", sessionId: "s", title: "t", asked: "a", said: "s" },
  right: { with: [2, 2], without: [0, 2] },
  at: 1,
});

/** A session he had to correct once, on a connection practice may use. fx's own folder is in a home of the test's. */
export async function corrected(t: Parameters<typeof fixture>[0], opts: { model?: string; similar?: { message: string; must: string } } = {}) {
  const realHome = process.env.HOME;
  const f = await fixture(t);
  const home = path.join(f.root, "home");
  fs.mkdirSync(home);
  process.env.HOME = home;
  t.after(() => void (process.env.HOME = realHome));
  const behave = (list: unknown[]) => f.put(".fake-fx/behave.json", JSON.stringify(list));
  behave(BEHAVE);
  f.put("date.js", 'export const date = "";\n');
  // An earlier similar job of this project, with its own starting files and its own check.
  const tree = (await f.runs.snapshots.take(f.project)).tree;
  const near = opts.similar ?? { message: SIMILAR, must: SIMILAR_MUST };
  f.runs.learned.exams.saveJob({ ruleId: "job_earlier", projectId: f.projectId, message: near.message, tree, must: near.must, at: 1, sessionId: "ses_earlier", turn: 1 });
  f.store.updateSession(f.id, { connection: "opencode-go", model: opts.model ?? "m" });
  await f.go("please format the date");
  await f.go("no, write it like 31.12.2026");
  // The fake engine names its own model; what he picked is what counts.
  f.store.updateSession(f.id, { model: opts.model ?? "m" });

  const practise = (runs = f.runs, idleMs = 100) => {
    const practice = new Practice(runs, { idleMs });
    t.after(() => practice.close());
    return practice;
  };
  /** Until the session counts as looked at and nothing is being practised. */
  const judged = (practice: Practice, runs = f.runs) => f.until(() => runs.learned.judged(f.id) !== undefined && !practice.state().practising, "practice", 120_000);
  const copies = () => {
    try {
      return fs.readdirSync(path.join(f.data, "copies"));
    } catch {
      return [];
    }
  };
  /** The processes that still work in a copy. */
  const inCopies = () =>
    fs.readdirSync("/proc").filter((pid) => {
      try {
        return /^\d+$/.test(pid) && fs.readFileSync("/proc/" + pid + "/cmdline", "utf8").includes(path.join(f.data, "copies"));
      } catch {
        return false;
      }
    });
  const pending = () => f.runs.learned.unfinished(f.id, f.store.getSession(f.id)!.turns);
  return { ...f, home, behave, practise, judged, copies, inCopies, pending };
}
