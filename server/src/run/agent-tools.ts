// What the agent may ask of Stolos while it works. Every answer is one line it can act on.
import path from "node:path";
import { saveNote } from "../memory.ts";
import { runOssScout } from "../intake/oss-scout.ts";
import type { Asks } from "./asks.ts";
import type { DoorTools } from "./door.ts";
import type { Outside } from "./outside.ts";
import type { Turn } from "./turn.ts";

/** Lines one request may add to his note. */
const NOTES_PER_TURN = 3;

type Here = {
  emit: (type: string, data: Record<string, unknown>) => void;
  asks: Asks;
  /** The turn that is running; null once he stopped it. */
  turn: () => Turn | null;
  outside: () => Outside;
  /** This project's note in his vault. */
  note: () => string | null;
  /** Mid-job search of past runs, notes, lessons and skills; absent in a practice run. */
  search?: (query: string) => Promise<string> | string;
  /** Active workspace directory (confines local oss_scout vetting strictly inside this folder). */
  project?: () => string;
  /** A practice run: nobody is there to answer or to say yes. */
  alone: () => boolean;
};

const idle = (what: string): string => "Nothing is running, so " + what + ".";

export function agentTools(here: Here): DoorTools {
  return {
    runOutside: async (command, why) => {
      if (here.alone()) return "Not possible here. Go on without it.";
      const turn = here.turn();
      return turn ? here.outside().run(command, why, turn.signal) : idle("it did not run");
    },
    askHim: async (question, choices, show) => {
      if (here.alone()) return "The user is not here. Decide yourself and say what you chose.";
      const turn = here.turn();
      if (!turn) return idle("he was not asked");
      const options = choices.map(({ title, ...more }) => ({ id: title, label: title, tone: "plain" as const, ...more }));
      const answer = await here.asks.ask({ kind: "question", from: "main", title: question, ...(show ? { detail: show } : {}), options, freeText: true });
      const said = answer.text ?? answer.choice;
      if (said === null) return "Stopped before he answered.";
      turn.words.push(question + " He answered: " + said);
      return "He answered: " + said;
    },
    check: async (command) => here.turn()?.evidence.check(command) ?? idle("it did not run"),
    plan: (steps) => here.emit("plan", { steps }),
    ...(here.search ? { search: here.search } : {}),
    ...(here.alone() ? {} : { ossScout: (args) => runOssScout(args, { projectRoot: here.project?.() }) }),
    note: (text) => {
      const turn = here.turn();
      if (!turn) return idle("nothing was saved");
      if (turn.notes >= NOTES_PER_TURN) return "Not saved: " + NOTES_PER_TURN + " lines for one request is enough. Say the rest in your reply.";
      const file = here.note();
      const { saved, answer } = saveNote(text, file);
      if (saved) {
        turn.notes++;
        here.emit("noted", { text: saved, where: path.basename(file!) });
      }
      return answer;
    },
  };
}
