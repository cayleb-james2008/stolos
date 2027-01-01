import { spawn } from "node:child_process";
import { doorOpen } from "../verdict.ts";
import { saysYes, toAgent } from "../../../opencode/gui/words.ts";
import type { Answer, Asks } from "./asks.ts";

const KEEP = 20 * 1024;

/** Commands he allowed to leave the box. One yes runs one exact command once. */
export class Outside {
  private yes: string[] = [];
  private used: string[] = [];
  /** The command he said yes to with something for the agent to read first. It then runs without asking, once in that turn. */
  private agreed: { command: string; turn: AbortSignal } | null = null;
  private cwd: string;
  private asks: Asks;
  /** How many have run; a turn reads the difference. */
  count = 0;

  constructor(cwd: string, asks: Asks) {
    this.cwd = cwd;
    this.asks = asks;
  }

  async run(command: string, why: string, signal: AbortSignal): Promise<string> {
    const agreed = this.agreed?.command === command && this.agreed.turn === signal;
    this.agreed = null;
    const answer: Answer = agreed ? { choice: "yes" } : await this.asks.ask({
      kind: "outside",
      from: "main",
      title: "Run this outside the box?",
      detail: why,
      command,
      options: [
        { id: "yes", label: "Yes, run it once", tone: "danger" },
        { id: "no", label: "No", tone: "plain" },
      ],
      freeText: true,
    });
    if (answer.choice === null || signal.aborted) return "Stopped before he answered. It did not run.";
    if (answer.choice === "reply" && saysYes(answer.text ?? "")) this.agreed = { command, turn: signal };
    if (answer.choice !== "yes") return answer.text ? toAgent(answer.text, answer.choice === "no") : "He said no. Do not try another way.";
    this.yes.push(command);
    const door = await doorOpen(command, this.yes, this.used);
    if (!door.run) return "Stolos could not confirm his yes. It did not run.";
    if (signal.aborted) return "Stopped before it ran.";
    this.used.push(command);
    this.count++;
    return this.shell(command, signal);
  }

  private shell(command: string, signal: AbortSignal): Promise<string> {
    return new Promise((resolve) => {
      // Its own process group, so stop ends everything it started.
      const child = spawn("bash", ["-c", command], { cwd: this.cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      const add = (chunk: Buffer) => (out = (out + chunk.toString("utf8")).slice(-KEEP));
      child.stdout.on("data", add);
      child.stderr.on("data", add);
      const kill = () => {
        try {
          if (child.pid) process.kill(-child.pid, "SIGKILL");
        } catch {
          // already gone
        }
      };
      signal.addEventListener("abort", kill, { once: true });
      let settled = false;
      const done = (status: string) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener("abort", kill);
        resolve(status + "\n" + out);
      };
      child.on("error", (err) => done("It could not start: " + err.message));
      child.on("close", (code, sig) => done("Exit code " + (code ?? sig)));
      // A server left running in the background must not hold the answer forever.
      child.on("exit", (code, sig) => setTimeout(() => done("Exit code " + (code ?? sig)), 500).unref());
    });
  }
}
