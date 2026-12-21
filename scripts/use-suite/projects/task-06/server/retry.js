export const MAX_DELAY_MS = 60_000;

export function nextDelay(attempt) {
  return Math.min(1000 * 2 ** attempt, MAX_DELAY_MS);
}
