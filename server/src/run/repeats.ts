// What a turn remembers about checks it already ran: why one cannot run, one that fails the same way, a shell loop.
import type { CheckFact } from "./proof.ts";
import { moduleError } from "./proof.ts";

export class Repeats {
  private cannot = new Map<string, string>();
  private sameFail = new Map<string, { end: string; line: string }>();
  private shellFails = new Map<string, { sig: string; n: number }>();
  private nudge: (text: string) => void;

  constructor(nudge?: (text: string) => void) {
    this.nudge = nudge ?? (() => {});
  }

  block(command: string, why: string): void {
    this.cannot.set(command, why);
  }

  blocked(command: string): string | undefined {
    return this.cannot.get(command);
  }

  /** The firm answer when this command already failed on exactly these files, or null. */
  again(command: string, end: string): string | null {
    const prior = this.sameFail.get(command);
    if (!prior || prior.end !== end) return null;
    return "Already checked on these files: `" + command + "` failed (" + prior.line + "). It fails the same way before and after this change, so running it again will not help. Do not run it again; name it in your report and finish.";
  }

  failed(command: string, end: string, line: string): void {
    this.sameFail.set(command, { end, line });
  }

  clear(command: string): void {
    this.sameFail.delete(command);
  }

  /** A shell check that keeps failing the same way gets one word from Stolos to stop. */
  shell(command: string, exit: number, output: string): void {
    if (exit === 0) {
      this.shellFails.delete(command);
      return;
    }
    const tail = output.trim().split("\n").filter(Boolean).at(-1) ?? "";
    const sig = exit + ":" + (moduleError(output) || tail.slice(0, 200));
    const prev = this.shellFails.get(command);
    const n = prev && prev.sig === sig ? prev.n + 1 : 1;
    this.shellFails.set(command, { sig, n });
    if (n === 2) this.nudge("Stolos: `" + command + "` already failed the same way. Do not run it again; name the failure in your report and finish.");
  }

  /** A check that could not run here is still a failed fact about these files, never a pass. */
  missingFact(command: string, why: string, end: string, start: string | null): CheckFact {
    return { command, exit: 1, before: start ?? end, after: end, by: "stolos", seconds: 0, line: why, tail: "", output: "", names: [], failed: null, timedOut: false, missing: true };
  }
}
