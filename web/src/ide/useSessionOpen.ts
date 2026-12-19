import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { AppState, FleetEvent, PromptImage, SessionRec } from "@/lib/types";
import { applyEvent, emptyTranscript } from "@/lib/reduce";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { errText, isStaleOpen, staleOpenError, upsertSession } from "@/ide/appHelpers";

export type SessionOpenDeps = {
  bufferRef: MutableRefObject<FleetEvent[]>;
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

export function useSessionOpen(deps: SessionOpenDeps) {
  const {
    bufferRef,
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

  const openSessionInner = useCallback(async (id: string) => {
    const token = ++openSeqRef.current;
    openingRef.current = id;
    const prev = activeSessionRef.current;
    const sameSession = prev === id;
    if (prev) draftsRef.current.set(prev, draftRef.current);
    if (prev && !sameSession) {
      // Detach the run we left only when nothing is running or waiting on it, so another window's turn is safe.
      void api("/api/sessions/" + encodeURIComponent(prev) + "/close", { body: { onlyIfIdle: true } }).catch(() => undefined);
    }
    let res: { session: SessionRec; events: FleetEvent[] };
    try {
      res = await api<{ session: SessionRec; events: FleetEvent[] }>("/api/sessions/" + encodeURIComponent(id));
    } catch (e) {
      if (token === openSeqRef.current && openingRef.current === id) openingRef.current = null;
      if (token !== openSeqRef.current) throw staleOpenError();
      throw e;
    }
    if (token !== openSeqRef.current) return;
    openingRef.current = null;
    let t = emptyTranscript();
    let maxSeq = 0;
    for (const ev of res.events) {
      t = applyEvent(t, ev);
      if (ev.seq > maxSeq) maxSeq = ev.seq;
    }
    for (const ev of bufferRef.current) {
      if (ev.sessionId === id && ev.seq > maxSeq) {
        t = applyEvent(t, ev);
        if (ev.seq > maxSeq) maxSeq = ev.seq;
      }
    }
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

  return { openSessionInner, openSessionUi };
}
