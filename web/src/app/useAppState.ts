// Projects and runs, kept current by the event stream. Run events are handed to whoever has the run open.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errText } from "@/lib/api";
import { reportFront, WINDOW } from "./front.ts";
import { NO_DRAFT, setDraft } from "@/lib/drafts";
import { firstWords, UNTITLED } from "@/lib/format";
import type { AppState, FleetEvent, Learned, SessionRec } from "@/lib/types";

function upsert(list: SessionRec[], s: SessionRec): SessionRec[] {
  return list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? { ...x, ...s, next: s.next } : x)) : [s, ...list];
}

function fold(state: AppState, ev: FleetEvent): AppState {
  const d = ev.data || {};
  switch (ev.type) {
    case "session.created":
    case "session.updated":
      return d.session && (d.session.noProject || state.projects.some((p) => p.id === d.session.projectId)) ? { ...state, sessions: upsert(state.sessions, d.session) } : state;
    case "session.info":
      return { ...state, sessions: state.sessions.map((s) => (s.id === ev.sessionId && d.title ? { ...s, title: String(d.title) } : s)) };
    case "session.removed":
      return { ...state, sessions: state.sessions.filter((s) => s.id !== (d.id || ev.sessionId)) };
    case "project.removed":
      return { ...state, projects: state.projects.filter((p) => p.id !== d.id), sessions: state.sessions.filter((s) => s.projectId !== d.id) };
    case "learned.updated":
      return { ...state, learned: d as Learned };
    default:
      return state;
  }
}

export type Listener = { event: (ev: FleetEvent) => void; reconnected: () => void };

export function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  const [bootError, setBootError] = useState("");
  const [offline, setOffline] = useState(false);
  /** Counts up when there may be other models to pick from than before. */
  const [offers, setOffers] = useState(0);
  const listener = useRef<Listener>({ event: () => {}, reconnected: () => {} });

  const refresh = useCallback(async () => {
    const [next, learned] = await Promise.all([api<AppState>("/api/state"), api<Learned>("/api/learned").catch(() => undefined)]);
    setState({ ...next, learned });
  }, []);

  useEffect(() => {
    refresh().catch((e) => setBootError(errText(e)));
    const source = new EventSource("/api/events?window=" + WINDOW);
    let first = true;
    let quiet = () => {};
    source.addEventListener("hello", () => {
      setOffline(false);
      // A server that started again knows nothing of this window.
      quiet();
      quiet = reportFront();
      if (!first) {
        refresh().catch(() => {});
        setOffers((n) => n + 1);
        listener.current.reconnected();
      }
      first = false;
    });
    source.onerror = () => setOffline(true);
    source.addEventListener("fleet", (raw) => {
      let ev: FleetEvent;
      try {
        ev = JSON.parse((raw as MessageEvent).data);
      } catch {
        return;
      }
      // The list is another one: OpenCode came or went, or brought a folder.
      if (ev.type === "state.changed") void refresh().catch(() => {});
      if (ev.type === "state.changed" || ev.type === "models.changed") setOffers((n) => n + 1);
      setState((s) => (s ? fold(s, ev) : s));
      if (ev.type === "session.removed") setDraft(ev.data?.id || ev.sessionId, NO_DRAFT);
      listener.current.event(ev);
    });
    return () => {
      quiet();
      source.close();
    };
  }, [refresh]);

  const putSession = useCallback((s: SessionRec) => setState((prev) => (prev ? { ...prev, sessions: upsert(prev.sessions, s) } : prev)), []);
  /** A run he has just written to works from that moment on, in the list too. Returns the way to take that back. */
  const begin = useCallback((id: string, text: string) => {
    let before: SessionRec | undefined;
    let begun: SessionRec | undefined;
    const put = (change: (s: SessionRec) => SessionRec) => setState((prev) => prev && { ...prev, sessions: prev.sessions.map((s) => (s.id === id ? change(s) : s)) });
    put((s) => {
      before ??= s;
      return (begun ??= { ...s, status: "running", updatedAt: Date.now(), title: !s.title || s.title === UNTITLED ? firstWords(text) : s.title });
    });
    // What the server has said about the run since then is newer.
    return () => put((s) => (s === begun ? before! : s));
  }, []);
  return { state, setState, bootError, offline, offers, listener, refresh, putSession, begin };
}
