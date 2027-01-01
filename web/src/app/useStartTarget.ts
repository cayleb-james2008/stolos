// Which folder the start screen's words mean: asked after a short pause and once more on Enter.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { draftOf, watchDrafts } from "@/lib/drafts";

export type Known = { name: string; path: string };
const PAUSE_MS = 250;

type Answer = { ok: boolean; project: Known | null };
const ask = (text: string): Promise<Answer> =>
  api<{ project?: Known | null }>("/api/projects/for?text=" + encodeURIComponent(text))
    .then((r) => ({ ok: true, project: r?.project?.name && r.project.path ? r.project : null }))
    .catch(() => ({ ok: false, project: null }));

type State = { sessionId: string | null; matched: Known | null; manual: Known | null };

export function useStartTarget({ sessionId, enabled, current }: { sessionId: string | null; enabled: boolean; current: Known | null }) {
  const [state, setState] = useState<State>({ sessionId: null, matched: null, manual: null });
  const now: State = state.sessionId === sessionId ? state : { sessionId, matched: null, manual: null };

  useEffect(() => {
    setState({ sessionId, matched: null, manual: null });
  }, [sessionId]);

  useEffect(() => {
    const match = (project: (before: Known | null) => Known | null) =>
      setState((s) => (s.sessionId === sessionId && !s.manual && project(s.matched) !== s.matched ? { ...s, matched: project(s.matched) } : s));
    if (!enabled || now.manual || !sessionId) return match(() => null);
    let timer = 0;
    let gone = false;
    let heard: string | null = null;
    const words = () => draftOf(sessionId).text.trim();
    const listen = () => {
      const what = words();
      if (what === heard) return;
      heard = what;
      window.clearTimeout(timer);
      if (!what) return match(() => null);
      timer = window.setTimeout(() => void ask(what).then((a) => !gone && what === words() && match((before) => (a.ok ? a.project : before))), PAUSE_MS);
    };
    listen();
    const deaf = watchDrafts(listen);
    return () => {
      gone = true;
      deaf();
      window.clearTimeout(timer);
    };
  }, [sessionId, enabled, now.manual]);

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
