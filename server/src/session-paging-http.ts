import type http from "node:http";
import type { Engine } from "./engine.ts";
import { sendJson } from "./http-io.ts";
import { EVENT_PAGE_MAX, type EventsPage } from "./engine-events.ts";

export type SessionPageQuery = { ok: true; limit?: number; before?: number } | { ok: false; error: string };

/** Parse and validate optional event paging query parameters for session replay routes. */
export function parseSessionPageQuery(url: URL, limitKey = "limit"): SessionPageQuery {
  const out: { limit?: number; before?: number } = {};
  const limitRaw = url.searchParams.get(limitKey);
  if (limitRaw !== null) {
    if (!/^\d+$/.test(limitRaw)) return { ok: false, error: "Bad event limit" };
    const limit = Number(limitRaw);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > EVENT_PAGE_MAX) {
      return { ok: false, error: "Bad event limit" };
    }
    out.limit = limit;
  }
  const beforeRaw = url.searchParams.get("before");
  if (beforeRaw !== null) {
    if (!/^\d+$/.test(beforeRaw)) return { ok: false, error: "Bad before cursor" };
    const before = Number(beforeRaw);
    if (!Number.isSafeInteger(before)) return { ok: false, error: "Bad before cursor" };
    out.before = before;
  }
  return { ok: true, ...out };
}

export function pagingMeta(page: EventsPage) {
  return {
    hasEarlier: page.hasEarlier,
    oldestSeq: page.oldestSeq,
    limit: page.limit,
    totalEvents: page.totalEvents,
  };
}

export function sendSessionEventsPage(res: http.ServerResponse, url: URL, sessionId: string, engine: Engine): void {
  const q = parseSessionPageQuery(url);
  if (!q.ok) return sendJson(res, 400, { error: q.error });
  const page = engine.eventsPage(sessionId, { before: q.before, limit: q.limit });
  sendJson(res, 200, { events: page.events, metaEvents: page.metaEvents, paging: pagingMeta(page) });
}
