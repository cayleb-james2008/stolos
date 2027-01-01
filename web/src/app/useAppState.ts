// Projects and runs, kept current by the event stream. Run events are handed to whoever has the run open.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errText } from "@/lib/api";
import { reportFront, WINDOW } from "./front.ts";
import { keepWords } from "@/lib/drafts";
import { firstWords, runTitle, UNTITLED } from "@/lib/format";
import { fold, upsert } from "@/lib/fold";
import type { AppState, FleetEvent, Learned, SessionRec } from "@/lib/types";

export type Listener = { event: (ev: FleetEvent) => void; reconnected: () => void };

export function useAppState() {
  const [state, setState] = useState<AppState | null>(null);
  const [bootError, setBootError] = useState("");
  const [offline, setOffline] = useState(false);
  /** Counts up when there may be other models to pick from than before. */
  const [offers, setOffers] = useState(0);
  const listener = useRef<Listener>({ event: () => {}, reconnected: () => {} });
  /** What he should know about his unsent words when a chat was removed elsewhere. */
  const [kept, setKept] = useState("");
  const runs = useRef<SessionRec[]>([]);
  runs.current = state?.sessions ?? [];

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
      if (ev.type === "session.removed") {
        const id = ev.data?.id || ev.sessionId, title = runTitle(runs.current.find((s) => s.id === id)?.title);
        if (keepWords(id)) setKept("“" + title + "” was removed in OpenCode. What you had not sent is kept for your next new run.");
      }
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
      return (begun ??= { ...s, status: s.status === "attention" ? s.status : "running", updatedAt: Date.now(), title: !s.title || s.title === UNTITLED ? firstWords(text) : s.title });
    });
    // What the server has said about the run since then is newer.
    return () => put((s) => (s === begun ? before! : s));
  }, []);
  return { state, setState, bootError, offline, offers, listener, refresh, putSession, begin, kept, setKept };
}
