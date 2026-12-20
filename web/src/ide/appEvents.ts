import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { AppState, FleetEvent, GateResult, SessionRec } from "@/lib/types";
import { applyEvent, emptyTranscript } from "@/lib/reduce";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { errText, isStaleOpen, upsertSession, verdictLabel } from "@/ide/appHelpers";

import type { LiveTail } from "@/ide/useSessionOpen";

export type AppEventDeps = {
  openSessionInner: (id: string) => Promise<void>;
  bufferRef: MutableRefObject<FleetEvent[]>;
  liveTailRef: MutableRefObject<LiveTail>;
  activeSessionRef: MutableRefObject<string | null>;
  stateRef: MutableRefObject<AppState | null>;
  openSeqRef: MutableRefObject<number>;
  openingRef: MutableRefObject<string | null>;
  draftsRef: MutableRefObject<Map<string, string>>;
  draftRef: MutableRefObject<string>;
  setDisconnected: Dispatch<SetStateAction<boolean>>;
  setState: Dispatch<SetStateAction<AppState | null>>;
  setActiveSessionId: Dispatch<SetStateAction<string | null>>;
  setTranscript: Dispatch<SetStateAction<TranscriptState>>;
  setDraft: Dispatch<SetStateAction<string>>;
  setFallbackProjectId: Dispatch<SetStateAction<string | null>>;
};

/** Wire the /api/events stream; the returned cleanup closes it. */
export function subscribeAppEvents(deps: AppEventDeps): () => void {
  const {
    openSessionInner,
    bufferRef,
    liveTailRef,
    activeSessionRef,
    stateRef,
    openSeqRef,
    openingRef,
    draftsRef,
    draftRef,
    setDisconnected,
    setState,
    setActiveSessionId,
    setTranscript,
    setDraft,
    setFallbackProjectId,
  } = deps;
  const es = new EventSource("/api/events");
  es.addEventListener("open", () => setDisconnected(false));
  es.onerror = () => setDisconnected(true);
  es.addEventListener("hello", () => {
    setDisconnected(false);
    void (async () => {
      try {
        const s = await api<AppState>("/api/state");
        setState(s);
        const id = openingRef.current || activeSessionRef.current;
        if (id && s.sessions.some((x) => x.id === id)) await openSessionInner(id);
      } catch {
        // transient
      }
    })();
  });
  es.addEventListener("fleet", (raw) => {
    let ev: FleetEvent;
    try {
      ev = JSON.parse((raw as MessageEvent).data) as FleetEvent;
    } catch {
      return;
    }
    bufferRef.current.push(ev);
    if (bufferRef.current.length > 800) bufferRef.current.splice(0, bufferRef.current.length - 800);
    // Keep every live event for the open run so paging rebuilds never drop events older than the buffer cap.
    if (liveTailRef.current.sessionId && liveTailRef.current.sessionId === ev.sessionId) {
      liveTailRef.current.events.push(ev);
    }

    if (ev.type === "session.removed") {
      const id = String(ev.data?.id || ev.sessionId || "");
      if (id) {
        draftsRef.current.delete(id);
        setState((prev) => (prev ? { ...prev, sessions: prev.sessions.filter((x) => x.id !== id) } : prev));
        if (liveTailRef.current.sessionId === id) liveTailRef.current = { sessionId: null, events: [] };
        if (activeSessionRef.current === id) {
          openSeqRef.current += 1;
          activeSessionRef.current = null;
          setActiveSessionId(null);
          setTranscript(emptyTranscript());
          draftRef.current = "";
          setDraft("");
        }
        if (openingRef.current === id) {
          openSeqRef.current += 1;
          openingRef.current = null;
        }
      }
    } else if (ev.type === "project.removed") {
      const id = String(ev.data?.id || "");
      const removed = new Set<string>(Array.isArray(ev.data?.sessionIds) ? (ev.data.sessionIds as unknown[]).map(String) : []);
      for (const sid of removed) draftsRef.current.delete(sid);
      setState((prev) =>
        prev
          ? {
              ...prev,
              projects: prev.projects.filter((p) => p.id !== id),
              sessions: prev.sessions.filter((s) => s.projectId !== id && !removed.has(s.id)),
            }
          : prev,
      );
      if (liveTailRef.current.sessionId && removed.has(liveTailRef.current.sessionId)) {
        liveTailRef.current = { sessionId: null, events: [] };
      }
      if (activeSessionRef.current && removed.has(activeSessionRef.current)) {
        openSeqRef.current += 1;
        activeSessionRef.current = null;
        setActiveSessionId(null);
        setTranscript(emptyTranscript());
        draftRef.current = "";
        setDraft("");
      }
      if (openingRef.current && removed.has(openingRef.current)) {
        openSeqRef.current += 1;
        openingRef.current = null;
      }
      setFallbackProjectId((prev) => (prev === id ? null : prev));
    } else if (ev.type === "session.updated" || ev.type === "session.created") {
      const s = ev.data?.session as SessionRec | undefined;
      if (s) {
        setState((prev) =>
          prev && prev.projects.some((p) => p.id === s.projectId) ? { ...prev, sessions: upsertSession(prev.sessions, s) } : prev,
        );
      }
    } else if (ev.type === "session.info") {
      setState((prev) =>
        prev
          ? {
              ...prev,
              sessions: prev.sessions.map((x) =>
                x.id === ev.sessionId ? { ...x, title: String(ev.data?.title || x.title), updatedAt: Number(ev.data?.updatedAt || x.updatedAt) } : x,
              ),
            }
          : prev,
      );
    }
    if (ev.type === "permission.request" && ev.sessionId && ev.sessionId !== activeSessionRef.current) {
      const sess = stateRef.current?.sessions.find((s) => s.id === ev.sessionId);
      const rid = String(ev.data?.requestId || "");
      const sid = ev.sessionId;
      toast("Run needs approval" + (sess?.title ? ": " + sess.title : ""), {
        ...(rid ? { id: "perm:" + rid } : {}),
        // Keep action toasts up longer than Sonner's ~4 s default so the user can reach Open run.
        duration: 10000,
        action: {
          label: "Open run",
          onClick: () => {
            void openSessionInner(sid).catch((e) => {
              if (!isStaleOpen(e)) toast("Could not open run: " + errText(e));
            });
          },
        },
      });
    }
    if (ev.type === "gate" && ev.sessionId && ev.sessionId !== activeSessionRef.current) {
      const result = ev.data?.result as GateResult | undefined;
      const sid = ev.sessionId;
      const sess = stateRef.current?.sessions.find((s) => s.id === sid);
      if (result) {
        const turnKey = String(ev.data?.turnId || result.at || "");
        toast((sess?.title || "Run") + " finished — " + verdictLabel(String(result.verdict || "")), {
          id: "gate:" + sid + ":" + turnKey,
          description: result.summary,
          duration: 10000,
          action: {
            label: "Open run",
            onClick: () => {
              void openSessionInner(sid).catch((e) => {
                if (!isStaleOpen(e)) toast("Could not open run: " + errText(e));
              });
            },
          },
        });
      }
    }
    if (ev.sessionId && ev.sessionId === activeSessionRef.current) {
      setTranscript((t) => applyEvent(t, ev));
    }
  });
  return () => es.close();
}
