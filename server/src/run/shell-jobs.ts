// His commands, one at a time, so that it is known which one runs and Ctrl+C can end that one alone. The shell is the
// same non-interactive bash in the same place: each line goes to it wrapped, and it says when the line is done.
import fs from "node:fs";

export type Job = { n: number; command: string; startedAt?: number };
export type Queue = { jobs: Job[]; /** What it started with &, by its number in there. */ behind: Set<number>; held: string };

export const queue = (): Queue => ({ jobs: [], behind: new Set(), held: "" });

/** Said to a new shell: Ctrl+C ends the line that runs, loops and all, and the shell stays. */
export const BEGIN = "trap 'return 130 2>/dev/null' INT\n";

const quoted = (text: string): string => "'" + text.replaceAll("'", "'\\''") + "'";
/** What the shell is given for a job: read like a file, so that Ctrl+C can leave it wherever it is and what it
 *  declares stays. When it is done it says so, and what still runs behind it, in one go: what runs behind prints
 *  whenever it likes, also between two writes. `$?` stays the command's own. */
export const wrapped = (job: Job): string =>
  `. /dev/fd/3 3<<<${quoted(job.command)}; __was=$?; __behind=$(jobs -p); printf '\\036%s:%s\\n' ${job.n} "\${__behind//$'\\n'/ }"; (exit $__was)\n`;

const DONE = /\x1e(\d+):([\d ]*)\n/g;

/** What he gets to see of what the shell printed, and which jobs it says are done. */
export function heard(q: Queue, data: string): { text: string; done: number[] } {
  const done: number[] = [];
  let text = (q.held + data).replace(DONE, (_, n, pids: string) => {
    done.push(Number(n));
    q.behind = new Set(pids.split(" ").filter(Boolean).map(Number));
    return "";
  });
  // Such a line cut in two waits for its end.
  const cut = /\x1e(?:\d+(?::[\d ]*)?)?$/.exec(text)?.index;
  q.held = cut === undefined ? "" : text.slice(cut);
  if (cut !== undefined) text = text.slice(0, cut);
  return { text, done };
}

type Proc = { pid: number; parent: number; inside: number; name: string };

function processes(): Proc[] {
  return fs.readdirSync("/proc").flatMap((entry) => {
    const pid = Number(entry);
    if (!Number.isInteger(pid)) return [];
    try {
      const status = fs.readFileSync("/proc/" + pid + "/status", "utf8");
      const field = (name: string) => new RegExp("^" + name + ":\\s*(.*)$", "m").exec(status)?.[1] ?? "";
      return [{ pid, parent: Number(field("PPid")), inside: Number(field("NSpid").split(/\s+/).at(-1)), name: field("Name") }];
    } catch {
      return []; // gone meanwhile
    }
  });
}

/** Ctrl+C for the line that runs under `root`: its programs and the shell get it, what runs behind does not. */
export function interrupt(root: number, behind: Set<number>): void {
  const all = processes();
  const under = (pid: number): Proc[] => all.filter((p) => p.parent === pid).flatMap((p) => [p, ...under(p.pid)]);
  const mine = [...all.filter((p) => p.pid === root), ...under(root)];
  const shell = mine.find((p) => p.name === "bash" && all.find((up) => up.pid === p.parent)?.name !== "bash");
  if (!shell) return;
  const foreground = all.filter((p) => p.parent === shell.pid && !behind.has(p.inside)).flatMap((p) => [p, ...under(p.pid)]);
  for (const p of [...foreground, shell]) {
    try {
      process.kill(p.pid, "SIGINT");
    } catch {
      // ended by itself
    }
  }
}
