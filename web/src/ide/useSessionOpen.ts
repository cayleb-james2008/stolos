import { useCallback, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { AppState, FleetEvent, PromptImage, SessionRec } from "@/lib/types";
import { applyEvent, emptyTranscript } from "@/lib/reduce";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { errText, isStaleOpen, staleOpenError, upsertSession } from "@/ide/appHelpers";

export type LiveTail = { sessionId: string | null; events: FleetEvent[] };

export type SessionOpenDeps = {
  bufferRef: MutableRefObject<FleetEvent[]>;
  liveTailRef: MutableRefObject<LiveTail>;
  transcriptRef: MutableRefObject<TranscriptState>;
  activeSessionRef: MutableRefObject<string | null>;
  openSeqRef: MutableRefObject<number>;
  openingRef: MutableRefObject<string | null>;
  draftRef: MutableRefObject<string>;
  draftsRef: MutableRefObject<Map<string, string>>;
  setActiveSessionId: Dispatch<SetStateAction<string | null>>;
  setFallbackProjectId: Dispatch<SetStateAction<string | null>>;
  setTranscript: Dispatch<SetStateAction<TranscriptState>>;
  setDraft: Dispatch<SetStateAction<string>>;
  setDraftImages: Dispatch<SetStateAction<PromptImage[]>>;
  setState: Dispatch<SetStateAction<AppState | null>>;
};

type SessionResponse = {
  session: SessionRec;
  events: FleetEvent[];
  metaEvents?: FleetEvent[];
  paging?: { hasEarlier?: boolean; oldestSeq?: number | null };
};

/** Merge event lists in seq order, dropping duplicate seq values. */
function mergeBySeq(...lists: FleetEvent[][]): FleetEvent[] {
  const seen = new Set<number>();
  const out: FleetEvent[] = [];
  for (const ev of lists.flat()) {
    if (seen.has(ev.seq)) continue;
    seen.add(ev.seq);
    out.push(ev);
  }
  return out.sort((a, b) => a.seq - b.seq);
}

function lastSeq(events: FleetEvent[]): number {
  let max = 0;
  for (const ev of events) if (ev.seq > max) max = ev.seq;
  return max;
}

function reduceEvents(events: FleetEvent[]): TranscriptState {
  let t = emptyTranscript();
  for (const ev of events) t = applyEvent(t, ev);
  return t;
}

function findEvent(seq: number, ...lists: FleetEvent[][]): FleetEvent | null {
  for (const ev of lists.flat()) if (ev.seq === seq) return ev;
  return null;
}

export function useSessionOpen(deps: SessionOpenDeps) {
  const {
    bufferRef,
    liveTailRef,
    transcriptRef,
    activeSessionRef,
    openSeqRef,
    openingRef,
    draftRef,
    draftsRef,
    setActiveSessionId,
    setFallbackProjectId,
    setTranscript,
    setDraft,
    setDraftImages,
    setState,
  } = deps;

  const pagingRef = useRef<{ sessionId: string; metaEvents: FleetEvent[]; events: FleetEvent[]; hasEarlier: boolean }>({
    sessionId: "",
    metaEvents: [],
    events: [],
    hasEarlier: false,
  });
  const loadingEarlierRef = useRef(false);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);

  const openSessionInner = useCallback(async (id: string) => {
    const token = ++openSeqRef.current;
    openingRef.current = id;
    setHasEarlier(false);
    loadingEarlierRef.current = false;
    setLoadingEarlier(false);
    // Do not clear the live tail while opening the same session: events may have arrived since the last open.
    const prevTail = liveTailRef.current;
    if (prevTail.sessionId !== id) liveTailRef.current = { sessionId: id, events: [] };
    pagingRef.current = { sessionId: id, metaEvents: [], events: [], hasEarlier: false };
    const prev = activeSessionRef.current;
    const sameSession = prev === id;
    if (prev) draftsRef.current.set(prev, draftRef.current);
    if (prev && !sameSession) {
      // Detach the run we left only when nothing is running or waiting on it, so another window's turn is safe.
      void api("/api/sessions/" + encodeURIComponent(prev) + "/close", { body: { onlyIfIdle: true } }).catch(() => undefined);
    }
    let res: SessionResponse;
    try {
      res = await api<SessionResponse>("/api/sessions/" + encodeURIComponent(id));
    } catch (e) {
      if (liveTailRef.current.sessionId === id) {
        liveTailRef.current =
          prevTail.sessionId === id
            ? { sessionId: id, events: mergeBySeq(prevTail.events, liveTailRef.current.events) }
            : prevTail;
      }
      if (token === openSeqRef.current && openingRef.current === id) openingRef.current = null;
      if (token !== openSeqRef.current) throw staleOpenError();
      throw e;
    }
    if (token !== openSeqRef.current) {
      if (liveTailRef.current.sessionId === id) liveTailRef.current = prevTail;
      return;
    }
    openingRef.current = null;
    const metaEvents = res.metaEvents ?? [];
    // Seed the tail with buffered events for this run that are newer than the returned page.
    const pageMax = lastSeq([...metaEvents, ...res.events]);
    if (liveTailRef.current.sessionId !== id) liveTailRef.current = { sessionId: id, events: [] };
    const buffered = bufferRef.current.filter((ev) => ev.sessionId === id && ev.seq > pageMax);
    const tailEvents = mergeBySeq(liveTailRef.current.events, buffered).filter((ev) => ev.seq > pageMax);
    liveTailRef.current = { sessionId: id, events: tailEvents };
    pagingRef.current = { sessionId: id, metaEvents, events: res.events.slice(), hasEarlier: Boolean(res.paging?.hasEarlier) };
    setHasEarlier(Boolean(res.paging?.hasEarlier));
    let t = reduceEvents(mergeBySeq(metaEvents, res.events, tailEvents));
    t = { ...t, title: t.title || res.session.title };
    activeSessionRef.current = id;
    transcriptRef.current = t;
    setActiveSessionId(id);
    setFallbackProjectId(res.session.projectId);
    setTranscript(t);
    if (!sameSession) {
      setDraftImages([]);
      const restoredDraft = draftsRef.current.get(id) ?? "";
      draftRef.current = restoredDraft;
      setDraft(restoredDraft);
    }
    setState((s) => (s ? { ...s, sessions: upsertSession(s.sessions, res.session) } : s));
    void api<{ configOptions?: TranscriptState["configOptions"] }>("/api/sessions/" + encodeURIComponent(id) + "/attach", { body: {} })
      .then((r) => {
        if (token !== openSeqRef.current) return;
        if (r?.configOptions?.length) {
          setTranscript((cur) => (cur.configOptions.length ? cur : { ...cur, configOptions: r.configOptions! }));
        }
      })
      .catch((e) => {
        if (token !== openSeqRef.current) return;
        if (!isStaleOpen(e)) toast("Engine not connected: " + errText(e));
      });
  }, []);

  const openSessionUi = useCallback(
    async (id: string) => {
      try {
        await openSessionInner(id);
      } catch (e) {
        if (!isStaleOpen(e)) toast("Could not open run: " + errText(e));
      }
    },
    [openSessionInner],
  );

  const loadEarlier = useCallback(async () => {
    const id = activeSessionRef.current;
    const cur = pagingRef.current;
    if (!id || loadingEarlierRef.current || cur.sessionId !== id || !cur.hasEarlier) return;
    const before = cur.events.length ? cur.events[0].seq : null;
    if (before === null) return;
    const token = openSeqRef.current;
    loadingEarlierRef.current = true;
    setLoadingEarlier(true);
    try {
      const res = await api<{ events: FleetEvent[]; paging?: { hasEarlier?: boolean } }>(
        "/api/sessions/" + encodeURIComponent(id) + "/events?before=" + before,
      );
      if (token !== openSeqRef.current || activeSessionRef.current !== id) return;
      const merged = mergeBySeq(cur.metaEvents, res.events, cur.events);
      const nextHasEarlier = Boolean(res.paging?.hasEarlier);
      pagingRef.current = { sessionId: id, metaEvents: cur.metaEvents, events: merged, hasEarlier: nextHasEarlier };
      setHasEarlier(nextHasEarlier);
      const previous = transcriptRef.current;
      // Replay the full live tail (not only the 800-event buffer) so long runs keep recent events.
      const live = liveTailRef.current.sessionId === id ? liveTailRef.current.events : [];
      const tail = mergeBySeq(live, bufferRef.current.filter((ev) => ev.sessionId === id)).filter(
        (ev) => ev.seq > lastSeq(merged),
      );
      let t = reduceEvents(mergeBySeq(merged, tail));
      t = {
        ...t,
        title: t.title || previous.title,
        configOptions: t.configOptions.length ? t.configOptions : previous.configOptions,
        commands: t.commands.length ? t.commands : previous.commands,
      };
      transcriptRef.current = t;
      setTranscript(t);
    } catch (e) {
      if (token === openSeqRef.current) toast("Could not load earlier history: " + errText(e));
    } finally {
      if (token === openSeqRef.current) {
        loadingEarlierRef.current = false;
        setLoadingEarlier(false);
      }
    }
  }, []);

  /** Resolve one replay event by seq from this run only; pages earlier events read-only if needed. */
  const resolveReplayEvent = useCallback(async (seq: number): Promise<FleetEvent | null> => {
    const id = activeSessionRef.current;
    if (!id) return null;
    const search = () => {
      const cur = pagingRef.current;
      if (cur.sessionId !== id) return null;
      const live = liveTailRef.current.sessionId === id ? liveTailRef.current.events : [];
      return findEvent(seq, cur.metaEvents, cur.events, live, bufferRef.current.filter((ev) => ev.sessionId === id));
    };
    const found = search();
    if (found) return found;
    const token = openSeqRef.current;
    while (pagingRef.current.sessionId === id && pagingRef.current.hasEarlier) {
      const cur = pagingRef.current;
      const before = cur.events.length ? cur.events[0].seq : null;
      if (before === null) break;
      try {
        const res = await api<{ events: FleetEvent[]; paging?: { hasEarlier?: boolean } }>(
          "/api/sessions/" + encodeURIComponent(id) + "/events?before=" + before,
        );
        if (token !== openSeqRef.current || activeSessionRef.current !== id) return null;
        const latest = pagingRef.current;
        if (latest.sessionId !== id) return null;
        const merged = mergeBySeq(latest.metaEvents, res.events, latest.events);
        const nextHasEarlier = Boolean(res.paging?.hasEarlier);
        pagingRef.current = { sessionId: id, metaEvents: latest.metaEvents, events: merged, hasEarlier: nextHasEarlier };
        setHasEarlier(nextHasEarlier);
        const previous = transcriptRef.current;
        const live = liveTailRef.current.sessionId === id ? liveTailRef.current.events : [];
        const tail = mergeBySeq(live, bufferRef.current.filter((ev) => ev.sessionId === id)).filter((ev) => ev.seq > lastSeq(merged));
        let t = reduceEvents(mergeBySeq(merged, tail));
        t = {
          ...t,
          title: t.title || previous.title,
          configOptions: t.configOptions.length ? t.configOptions : previous.configOptions,
          commands: t.commands.length ? t.commands : previous.commands,
        };
        transcriptRef.current = t;
        setTranscript(t);
        const hit = search();
        if (hit) return hit;
      } catch {
        return null;
      }
    }
    return search();
  }, []);

  return { openSessionInner, openSessionUi, hasEarlier, loadingEarlier, loadEarlier, resolveReplayEvent };
}
