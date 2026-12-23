// When a lesson has earned its place: it must be right every time with the rule, wrong every time without it, on
// the job it came from and on a similar job. A rule that does nothing passes one job with probability
// p^2 * (1-p)^2 <= 1/16 at any chance p of a right answer, under 1 in 10; passing both jobs can only lower it.

/** Tries with the rule, and tries without it, on one job. */
export const TRIES = 2;
export const MIN_RIGHT = 2;

/** [times right, times tried] */
export type Right = [number, number];
export type Counts = { with: Right; without: Right };

export const passJob = (counts: Counts): boolean =>
  counts.with[1] >= TRIES && counts.without[1] >= TRIES && counts.with[0] >= MIN_RIGHT && counts.without[0] === 0;

/** Kept only when it made the difference on its own job and on a similar job. */
export const earnsPlace = (own: Counts, similar: Counts): boolean => passJob(own) && passJob(similar);
