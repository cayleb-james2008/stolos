// Something on its way to rest: a spring without bounce, worked out exactly, so it looks the same at 60 and at 200
// frames a second. `x` is how far there is still to go; whatever is added to it on the way is taken along smoothly.
export type Spring = { x: number; v: number };

/** `floor`: never slower than this, so the last few pixels do not crawl. */
export function relax(s: Spring, seconds: number, pace: number, floor = 0): void {
  const c = s.v + pace * s.x;
  const left = Math.exp(-pace * seconds);
  const x = (s.x + c * seconds) * left;
  s.v = (s.v - pace * c * seconds) * left;
  const least = Math.sign(s.x) * Math.max(0, Math.abs(s.x) - floor * seconds);
  // Only the end of the way: at the start it is still gathering speed.
  s.x = Math.abs(x) > Math.abs(least) && c * s.x > 0 && Math.abs(s.v) > Math.abs(pace * s.x) * 0.5 ? least : x;
}