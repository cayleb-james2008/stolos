import type { FleetEvent } from "./types.ts";

/** Lists of one run's events as one list in order. */
export function merge(...lists: FleetEvent[][]): FleetEvent[] {
  const bySeq = new Map<number, FleetEvent>();
  for (const list of lists) for (const ev of list) bySeq.set(ev.seq, ev);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

/** The newest page and what arrived live while it loaded. The page holds a streamed message as one event, so live
 *  pieces it already covers would say the same words twice. */
export function withLive(page: FleetEvent[], live: FleetEvent[]): FleetEvent[] {
  const last = page.at(-1)?.seq ?? 0;
  return merge(page, live.filter((ev) => ev.seq > last));
}
