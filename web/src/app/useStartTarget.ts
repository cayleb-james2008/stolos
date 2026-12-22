// Which folder the start screen's words mean: asked after a short pause and once more on Enter.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export type Known = { name: string; path: string };
const PAUSE_MS = 250;

type Answer = { ok: boolean; project: Known | null };
const ask = (text: string): Promise<Answer> =>
  api<{ project?: Known | null }>("/api/projects/for?text=" + encodeURIComponent(text))
    .then((r) => ({ ok: true, project: r?.project?.name && r.project.path ? r.project : null }))
    .catch(() => ({ ok: false, project: null }));

type State = { sessionId: string | null; matched: Known | null; manual: Known | null };

export function useStartTarget({ sessionId, text, enabled, current }: {
  sessionId: string | null;
  text: string;
  enabled: boolean;
  current: Known | null;
}) {
  const [state, setState] = useState<State>({ sessionId: null, matched: null, manual: null });
  const now: State = state.sessionId === sessionId ? state : { sessionId, matched: null, manual: null };
  const words = text.trim();

  useEffect(() => {
    setState({ sessionId, matched: null, manual: null });
  }, [sessionId]);

  useEffect(() => {
    if (!enabled || now.manual || !words) {
      setState((s) => (s.sessionId === sessionId && s.matched ? { ...s, matched: null } : s));
      return;
    }
    let gone = false;
    const timer = window.setTimeout(() => {
      void ask(words).then((a) => {
        if (!gone) setState((s) => (s.sessionId === sessionId && !s.manual ? { ...s, matched: a.ok ? a.project : s.matched } : s));
      });
    }, PAUSE_MS);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [sessionId, words, enabled, now.manual]);

  const pick = (project: Known) => setState({ sessionId, matched: null, manual: project });

  // Asked once more when he presses Enter; what he picked by hand stays. On no answer, today's folder.
  const resolve = async (what: string): Promise<Known | null> => {
    if (now.manual) return now.manual;
    if (!what.trim()) return null;
    const a = await ask(what);
    return a.ok ? a.project : null;
  };

  return { target: now.manual ?? now.matched ?? current, pick, resolve };
}
