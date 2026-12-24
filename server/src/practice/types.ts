// The records practice keeps: a kept rule, one that faded or dropped, an unfinished practice, and the day's cost.
import type { Lesson } from "./coach.ts";

/** [times right, times tried] */
export type Right = [number, number];
/** What a lesson can become: a line, or the smallest thing that holds it. */
export type Form = "lesson" | "check" | "skill" | "tool" | "role";
/** A project where the lesson was proved on real jobs. */
export type Proved = { projectId: string; name: string };
export type Rule = {
  id: string;
  text: string;
  /** null: for every project, because the user said so. */
  projectId: string | null;
  /** The coach thinks it holds everywhere; until the user agrees it stays in its project. */
  everywhere?: "suggested";
  from: { projectId: string; sessionId: string; title: string; asked: string; said: string };
  right: { with: Right; without: Right };
  at: number;
  /** The model it was proved on. A different model makes it stale until it is tried again. */
  model?: string;
  /** The service the model is on, when known. */
  connection?: string;
  /** Strength: rises on a good use, falls on a wrong use or a long rest. */
  weight?: number;
  /** When it was last used on a real job. Older rules without it are not aged until first use. */
  usedAt?: number;
  /** A model change to try it again on before it is trusted again. */
  staleFor?: { connection?: string; model: string; effort?: string };
  /** Projects where it was proved on real jobs. Proved in two, it holds in every project. */
  provedIn?: Proved[];
  /** The smallest thing that holds it. Unset or "lesson": sent as a line in the agent's message. */
  form?: Form;
  /** What the form holds: a shell command for a check or tool, the instruction for a skill or role. */
  formText?: string;
  /** Where the form lives in the project, relative to its folder. */
  formPath?: string;
};
/** A lesson that is no longer active, with the reason, shown where it was listed. */
export type Retired = {
  provedIn?: Proved[];
  id: string;
  text: string;
  projectId: string | null;
  from: Rule["from"];
  right: Rule["right"];
  /** The model the lesson was proved on. */
  model?: string;
  connection?: string;
  how: "faded" | "dropped";
  reason: string;
  at: number;
};
/** An unfinished practice of a session at a number of turns: everything measured so far. */
export type Pending = {
  turns: number;
  /** Real errors. Being interrupted by the user is none. */
  errors: number;
  /** Already counted as one of the day's sessions. */
  spent: boolean;
  /** The model these tries were measured on. A change starts the tries again on the new model. */
  model?: string;
  connection?: string;
  /** Which request of the session this unfinished practice is for. */
  turn?: number;
  kind?: "correction" | "repair";
  lesson?: Lesson;
  /** The judge said no to the corrected answer, and yes to the one after the corrections. */
  proof: { first?: boolean; fixed?: boolean };
  /** Own job, and a similar job, each [times right, times tried] with the rule and without it. */
  with: Right;
  without?: Right;
  /** The saved job exam tried as the similar job. */
  near?: string;
  similar?: { with: Right; without?: Right };
  /** Old exams: "passed", or how often failed. */
  exams: Record<string, "passed" | number>;
};
export type Cost = { sessions: number; tokens: number };
/** The last practice that ran, for one quiet line in the Memory tab. */
export type Last = { at: number; line: string };
