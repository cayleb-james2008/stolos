// What a lesson that changes nothing gets kept at, over many simulated trials, and that it must help a similar job too.
import test from "node:test";
import assert from "node:assert/strict";
import { skip } from "./run-harness.ts";
import { earnsPlace, FADE_BELOW, MAX_WEIGHT, START_WEIGHT, TRIES, verdict, type Counts, type Right } from "../src/practice/odds.ts";
import { RULE, SIMILAR_MUST, answer, corrected, JUDGE, right, wrong } from "./practice-kit.ts";

/** Mulberry32: the same trials every time. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The test before: two right with the rule before two wrong, then one try without the rule. */
function oldKept(right: () => boolean): boolean {
  let withRule = 0, against = 0;
  while (withRule < 2 && against < 2) {
    if (right()) withRule++;
    else against++;
  }
  if (withRule < 2) return false;
  return !right();
}

/** The test now: earnsPlace on its own job and on a similar job. */
function nowKept(right: () => boolean): boolean {
  const job = () => {
    const withRule: Right = [0, 0];
    const withoutRule: Right = [0, 0];
    for (let i = 0; i < TRIES; i++) withRule[0] += Number(right()), withRule[1]++;
    for (let i = 0; i < TRIES; i++) withoutRule[0] += Number(right()), withoutRule[1]++;
    return { with: withRule, without: withoutRule };
  };
  return earnsPlace(job(), job());
}

test("a lesson that changes nothing is kept under 1 in 10 times, by simulation", (t) => {
  const N = 100_000;
  const before = rng(35);
  const after = rng(35);
  const rate = (kept: (right: () => boolean) => boolean, p: number, next: () => number) => {
    let count = 0;
    for (let i = 0; i < N; i++) if (kept(() => next() < p)) count++;
    return count / N;
  };
  const old = rate(oldKept, 0.5, before);
  let worst = 0;
  let worstP = 0;
  for (const p of [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95]) {
    const got = rate(nowKept, p, after);
    if (got > worst) { worst = got; worstP = p; }
  }
  t.diagnostic("before at p=0.5: " + (old * 100).toFixed(2) + "% (" + N + " trials)");
  t.diagnostic("after worst over p: " + (worst * 100).toFixed(2) + "% at p=" + worstP + " (" + N + " trials each)");
  assert.ok(old > 0.23 && old < 0.27, "the old test kept about 1 in 4: " + old);
  assert.ok(worst < 0.1, "a lesson that changes nothing is kept " + (worst * 100).toFixed(2) + "% of the time");
});

/** One real use of a kept lesson: tried twice with it and twice without it, then judged. */
function oneUse(pWith: number, pWithout: number, next: () => number): Counts {
  const withRule: Right = [0, 0];
  const withoutRule: Right = [0, 0];
  for (let i = 0; i < TRIES; i++) {
    if (next() < pWith) withRule[0]++;
    withRule[1]++;
  }
  for (let i = 0; i < TRIES; i++) {
    if (next() < pWithout) withoutRule[0]++;
    withoutRule[1]++;
  }
  return { with: withRule, without: withoutRule };
}

/** A kept lesson put to work `uses` times: it loses weight on a use that does not help, and drops when it hurts. */
function keptAfterUses(pWith: number, pWithout: number, next: () => number, uses: number): boolean {
  let weight = START_WEIGHT;
  for (let i = 0; i < uses; i++) {
    const said = verdict(oneUse(pWith, pWithout, next));
    if (said === "hurts") return false;
    if (said === "helps") weight = Math.min(MAX_WEIGHT, weight + 1);
    else weight -= 1;
    if (weight < FADE_BELOW) return false;
  }
  return true;
}

test("a kept lesson that changes nothing or hurts the job does not stay kept, by simulation", (t) => {
  const N = 100_000;
  const USES = 6;
  // Before: a kept lesson was never removed, so every one stayed kept for good (100%).
  const next = rng(35);
  let worst = 0;
  let worstP = 0;
  for (const p of [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95]) {
    let count = 0;
    for (let i = 0; i < N; i++) if (keptAfterUses(p, p, next, USES)) count++;
    const got = count / N;
    if (got > worst) { worst = got; worstP = p; }
  }
  // A lesson that hurts: 25% right with it, 75% right without it.
  const hurtNext = rng(36);
  let hurtCount = 0;
  for (let i = 0; i < N; i++) if (keptAfterUses(0.25, 0.75, hurtNext, USES)) hurtCount++;
  const hurt = hurtCount / N;
  t.diagnostic("a lesson that changes nothing, still kept before: 100%");
  t.diagnostic("a lesson that changes nothing, still kept after " + USES + " tries on a real job: " + (worst * 100).toFixed(2) + "% at p=" + worstP + " (" + N + " trials each)");
  t.diagnostic("a lesson that hurts the job, still kept before: 100%");
  t.diagnostic("a lesson that hurts the job, still kept after " + USES + " tries on a real job: " + (hurt * 100).toFixed(2) + "% (" + N + " trials)");
  assert.ok(worst < 1, "a lesson that changes nothing is still kept for good");
  assert.ok(hurt < 1, "a lesson that hurts is still kept for good");
  assert.ok(worst < 0.25, "a lesson that changes nothing is kept too often: " + (worst * 100).toFixed(2) + "%");
  assert.ok(hurt < 0.25, "a lesson that hurts is kept too often: " + (hurt * 100).toFixed(2) + "%");
});

test("a lesson that makes a sometimes-right job never right counts as hurting it", (t) => {
  // The job was right in 1 of 3 runs without the lesson but never right in 2 tries with it.
  assert.equal(verdict({ with: [0, 2], without: [1, 2] }), "hurts");
  assert.equal(verdict({ with: [0, 2], without: [0, 2] }), "none", "not right either way is no proof of harm");
});

test("a rule that only helps the job it came from is dropped", { skip, timeout: 240_000 }, async (t) => {
  const f = await corrected(t, { similar: { message: "show the date on the bill", must: SIMILAR_MUST } });
  f.behave([
    JUDGE,
    { match: "Practice review", do: [{ say: answer() }] },
    { match: "please format the date", told: RULE, do: [right] },
    { match: "please format the date", do: [wrong] },
    { match: "show the date on the bill", do: [wrong] },
  ]);
  await f.judged(f.practise());
  assert.deepEqual(f.runs.learned.rules(), []);
  assert.equal(f.runs.learned.today().sessions, 1);
});
