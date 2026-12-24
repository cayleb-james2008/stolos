// When a lesson has earned its place: it must be right every time with the rule, wrong every time without it, on
// the job it came from and on a similar job. A rule that does nothing passes one job with probability
// p^2 * (1-p)^2 <= 1/16 at any chance p of a right answer, under 1 in 10; passing both jobs can only lower it.
// The same test tells a later use apart: helps, hurts (the job was never right with it and was right at least once
// without it, so a rule that turns a sometimes-right job into a never-right one is dropped), or neither.

/** Tries with the rule, and tries without it, on one job. */
export const TRIES = 2;
export const MIN_RIGHT = 2;

/** A lesson's weight at birth. Use that goes right raises it; a wrong use or a long rest lowers it. */
export const START_WEIGHT = 3;
export const MAX_WEIGHT = 8;
/** Below this, or after this many days without use, it fades out of the agent's messages. */
export const FADE_BELOW = 0.5;
/** At or below this weight a lesson is fading: practice tries it again on its saved job before it goes. */
export const FADING_AT = 1;
/** Practice stops before the next try once a day has spent this many tokens. */
export const TOKENS_A_DAY = 250_000;
export const HALF_LIFE_DAYS = 30;

/** [times right, times tried] */
export type Right = [number, number];
export type Counts = { with: Right; without: Right };

export const passJob = (counts: Counts): boolean =>
  counts.with[1] >= TRIES && counts.without[1] >= TRIES && counts.with[0] >= MIN_RIGHT && counts.without[0] === 0;

/** Kept only when it made the difference on its own job and on a similar job. */
export const earnsPlace = (own: Counts, similar: Counts): boolean => passJob(own) && passJob(similar);

/** The job was never right with the rule and was right at least once without it. A job that was only right sometimes
 *  without the rule still shows the rule hurt it when it was never right with the rule. */
export const hurts = (counts: Counts): boolean =>
  counts.with[1] >= TRIES && counts.without[1] >= TRIES && counts.without[0] >= 1 && counts.with[0] === 0;

export type Verdict = "helps" | "hurts" | "none";

/** What one real job says about a lesson tried on it: it made the difference, it hurt, or neither. */
export const verdict = (counts: Counts): Verdict => (passJob(counts) ? "helps" : hurts(counts) ? "hurts" : "none");

/** Weight left after `days` without use. */
export const decayed = (weight: number, days: number): number => weight * 0.5 ** (Math.max(0, days) / HALF_LIFE_DAYS);
