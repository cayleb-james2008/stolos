import os from "node:os";
import type { CheckFact } from "./proof.ts";

/** The one sentence for a run whose folder was moved or deleted. */
export const folderGone = (folder: string): string =>
  "The project folder is gone: " + folder.replace(os.homedir() + "/", "~/") + ". Put it back, or add it again from its new place.";

/** Only documents, pictures, sound or video changed. */
export const NO_CODE = "no code changed";

/** Why a turn ended early, when it was not his Stop. */
const WHY: Record<string, string> = {
  cancelled: "You stopped it before it finished.",
  connection_lost: "The engine stopped unexpectedly. Your next message starts it again.",
  max_tokens: "The model reached its length limit. Ask it to carry on.",
  max_turn_requests: "The agent reached its step limit. Ask it to carry on.",
  refusal: "The model would not answer this. Say it another way, or pick another model.",
};

const sentence = (text: string): string => {
  const one = text.replace(/^(?:Error: )+/, "").replace(/\s+/g, " ").trim().slice(0, 300);
  return /[.!?]$/.test(one) ? one : one + ".";
};

export type Outcome = {
  stopped: string | null;
  error?: string;
  /** Why a check could not run at all. */
  missing: string;
  /** Whether this project has anything to check it with. */
  checkable: boolean;
  check?: CheckFact;
  /** Old tests that were rewritten and fail as they were. */
  outdated?: string[];
  /** Another check that did pass on the same files. */
  passed?: string;
};

/** One plain sentence for every result that is not simply good. */
export function reasonFor(word: string, line: string, o: Outcome): string | undefined {
  const check = o.check ? "\`" + o.check.command + "\`" : "The check";
  const counted = o.check ? ": " + o.check.line : "";
  switch (word) {
    case "VERIFIED":
      if (!o.outdated || !o.check) return undefined;
      return sentence(o.check.line) + " " + sentence(o.outdated.length ? (o.outdated.length === 1 ? "1 old test was" : o.outdated.length + " old tests were") + " rewritten to fit this change: " + o.outdated[0] : "Old tests were rewritten to fit this change");
    case "ANSWERED":
    case "CHECKED":
      return undefined;
    case "STOPPED":
      return o.error ? sentence(o.error) : (WHY[o.stopped ?? ""] ?? sentence(line));
    case "FAILED":
      if (o.check?.missing) return sentence(check + " could not run in Stolos: " + o.check.line);
      return sentence(check + " fails on the changed files" + counted);
    case "FAILED_BEFORE":
      return sentence(check + " was failing before this change and still fails" + counted) + (o.passed ? " What passed: `" + o.passed + "`." : "");
    case "CHECK_FAILED":
      return sentence(check + " did not pass" + counted);
    case "UNCHECKED":
      if (o.missing === NO_CODE) return "No code changed, so there was nothing to check.";
      if (o.missing) return sentence("Not checked: " + o.missing);
      return o.checkable ? "No check ran on these files, so nothing is proven." : "This project has no test or check that Stolos can run, so nothing is proven.";
    default:
      return sentence(line);
  }
}
