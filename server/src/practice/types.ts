// The records practice keeps: a kept rule, one that faded or dropped, an unfinished practice, and the day's cost.
import type { Lesson } from "./coach.ts";

/** [times right, times tried] */
export type Right = [number, number];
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
  /** Strength: rises on a good use, falls on a wrong use or a long rest. */
  weight?: number;
  /** When it was last used on a real job. Older rules without it are not aged until first use. */
  usedAt?: number;
  /** A model change to try it again on before it is trusted again. */
  staleFor?: { connection?: string; model: string; effort?: string };
};
/** A lesson that is no longer active, with the reason, shown where it was listed. */
export type Retired = {
  id: string;
  text: string;
  projectId: string | null;
  from: Rule["from"];
  right: Rule["right"];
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
