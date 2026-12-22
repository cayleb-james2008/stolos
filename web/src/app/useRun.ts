// The open run: its recorded pages, the live tail and the reduced state the screen draws.
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { api, errText, sessionUrl } from "@/lib/api";
import { merge, withLive } from "@/lib/run-log";
import { applyEvents, emptyRun, reduceEvents, type RunState } from "@/lib/run-state";
import type { ConfigOption, FleetEvent, SessionRec } from "@/lib/types";
import type { Listener } from "./useAppState.ts";

type Page = { session: SessionRec; preview?: string; events: FleetEvent[]; metaEvents?: FleetEvent[]; paging?: { hasEarlier?: boolean } };

export function useRun(listener: MutableRefObject<Listener>, putSession: (s: SessionRec) => void, onError: (text: string) => void) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [run, setRun] = useState<RunState>(emptyRun);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loading, setLoading] = useState(false);
  // Where the files of this run's project are served from, for pictures and pages in a reply.
  const [files, setFiles] = useState<string | null>(null);
  // Everything known about the open run, so earlier pages can be folded in underneath it.
  const log = useRef<{ id: string | null; events: FleetEvent[] }>({ id: null, events: [] });
  const queue = useRef<FleetEvent[]>([]);
  const timer = useRef(0);

  const flush = useCallback(() => {
    timer.current = 0;
    const batch = queue.current.splice(0);
    setRun((s) => applyEvents(s, batch));
  }, []);

  const open = useCallback(async (id: string | null) => {
    const prev = log.current.id;
    log.current = { id, events: [] };
    queue.current = [];
    setOpenId(id);
    if (prev !== id) setRun(emptyRun());
    setHasEarlier(false);
    if (prev && prev !== id) api(sessionUrl(prev, "close"), { onlyIfIdle: true }).catch(() => {});
    if (!id) return;
    setLoading(true);
    try {
      const page = await api<Page>(sessionUrl(id));
      if (log.current.id !== id) return;
      // Events that arrived while the page was loading are already in the log.
      log.current.events = merge(page.metaEvents ?? [], withLive(page.events, log.current.events));
      queue.current = [];
      const next = reduceEvents(log.current.events);
      setRun({ ...next, title: next.title || page.session.title });
      setHasEarlier(Boolean(page.paging?.hasEarlier));
      setFiles(page.preview ?? null);
      putSession(page.session);
      api<{ configOptions?: ConfigOption[] }>(sessionUrl(id, "attach"), {})
        .then((r) => {
          if (log.current.id === id && r?.configOptions?.length) setRun((s) => (s.configOptions.length ? s : { ...s, configOptions: r.configOptions! }));
        })
        .catch((e) => log.current.id === id && onError("The engine is not connected: " + errText(e)));
    } catch (e) {
      if (log.current.id === id) onError("Could not open the run: " + errText(e));
    } finally {
      if (log.current.id === id) setLoading(false);
    }
  }, [putSession, onError]);

  const loadEarlier = useCallback(async () => {
    const { id, events } = log.current;
    const before = events.find((e) => e.seq > 0)?.seq;
    if (!id || before === undefined) return;
    try {
      const page = await api<Page>(sessionUrl(id, "events") + "?before=" + before);
      if (log.current.id !== id) return;
      log.current.events = merge(page.events, log.current.events);
      queue.current = [];
      setRun((s) => {
        const next = reduceEvents(log.current.events);
        return { ...next, title: next.title || s.title, configOptions: next.configOptions.length ? next.configOptions : s.configOptions };
      });
      setHasEarlier(Boolean(page.paging?.hasEarlier));
    } catch (e) {
      onError("Could not load earlier history: " + errText(e));
    }
  }, [onError]);

  useEffect(() => {
    listener.current = {
      event: (ev) => {
        if (!ev.sessionId || ev.sessionId !== log.current.id) return;
        log.current.events.push(ev);
        queue.current.push(ev);
        // Deltas arrive many times a second; one redraw per short batch is enough.
        if (!timer.current) timer.current = window.setTimeout(flush, 40);
      },
      reconnected: () => {
        if (log.current.id) void open(log.current.id);
      },
    };
  }, [listener, open, flush]);

  const setConfig = useCallback((configOptions: ConfigOption[]) => setRun((s) => ({ ...s, configOptions })), []);
  return { openId, run, files, hasEarlier, loading, open, loadEarlier, setConfig };
}
