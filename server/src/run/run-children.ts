// In "Whole computer" a program of a run can leave the engine's process group (setsid or a new session).
// Such a program carries the run's own name in its environment, so it can be found and only it is ended.
import fs from "node:fs";

export const RUN_ENV = "STOLOS_RUN_ID";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

const alive = (pid: number): boolean => {
  try {
    const stat = fs.readFileSync("/proc/" + pid + "/stat", "utf8");
    const state = stat.slice(stat.lastIndexOf(")") + 2, stat.lastIndexOf(")") + 3);
    return state !== "Z" && state !== "X";
  } catch {
    return false;
  }
};

const marked = (pid: number, mark: string): boolean => {
  try {
    return fs.readFileSync("/proc/" + pid + "/environ", "utf8").split("\0").includes(mark);
  } catch {
    return false;
  }
};

/** End every process that carries this run's name in its environment. Never another one. */
export async function endRunChildren(runId: string | undefined): Promise<void> {
  if (!runId) return;
  const mark = RUN_ENV + "=" + runId;
  for (let round = 0; round < 50; round++) {
    let left = 0;
    for (const name of fs.readdirSync("/proc")) {
      const pid = Number(name);
      if (!Number.isInteger(pid) || pid <= 1 || pid === process.pid) continue;
      if (!marked(pid, mark)) continue;
      if (alive(pid)) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // already gone
        }
        left++;
      }
    }
    if (!left) return;
    await pause(20);
  }
}
