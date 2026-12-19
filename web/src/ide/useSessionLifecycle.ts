import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { AppState, ProjectRec, PromptImage, SessionRec } from "@/lib/types";
import { emptyTranscript } from "@/lib/reduce";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { errText, isStaleOpen, upsertSession } from "@/ide/appHelpers";

export type SessionLifecycleDeps = {
  openSeqRef: MutableRefObject<number>;
  openingRef: MutableRefObject<string | null>;
  activeSessionRef: MutableRefObject<string | null>;
  draftsRef: MutableRefObject<Map<string, string>>;
  draftRef: MutableRefObject<string>;
  stateRef: MutableRefObject<AppState | null>;
  setActiveSessionId: Dispatch<SetStateAction<string | null>>;
  setTranscript: Dispatch<SetStateAction<TranscriptState>>;
  setDraftImages: Dispatch<SetStateAction<PromptImage[]>>;
  setDraft: Dispatch<SetStateAction<string>>;
  setState: Dispatch<SetStateAction<AppState | null>>;
  setNewRunOpen: Dispatch<SetStateAction<boolean>>;
  setWorkspaceOpen: Dispatch<SetStateAction<boolean>>;
  setFallbackProjectId: Dispatch<SetStateAction<string | null>>;
  fallbackProjectId: string | null;
  openSessionInner: (id: string) => Promise<void>;
};

export function useSessionLifecycle(deps: SessionLifecycleDeps) {
  const {
    openSeqRef,
    openingRef,
    activeSessionRef,
    draftsRef,
    draftRef,
    stateRef,
    setActiveSessionId,
    setTranscript,
    setDraftImages,
    setDraft,
    setState,
    setNewRunOpen,
    setWorkspaceOpen,
    setFallbackProjectId,
    fallbackProjectId,
    openSessionInner,
  } = deps;

  const clearActiveSession = useCallback(() => {
    openSeqRef.current += 1;
    openingRef.current = null;
    const prev = activeSessionRef.current;
    if (prev) draftsRef.current.set(prev, draftRef.current);
    activeSessionRef.current = null;
    setActiveSessionId(null);
    setTranscript(emptyTranscript());
    setDraftImages([]);
    draftRef.current = "";
    setDraft("");
  }, []);

  const handleNewSession = useCallback(
    async (projectId: string) => {
      try {
        const res = await api<{ session: SessionRec }>("/api/sessions", { body: { projectId } });
        setState((prev) => (prev ? { ...prev, sessions: upsertSession(prev.sessions, res.session) } : prev));
        setNewRunOpen(false);
        setWorkspaceOpen(false);
        await openSessionInner(res.session.id);
        const name = stateRef.current?.projects.find((p) => p.id === projectId)?.name || "workspace";
        toast("New run started in " + name);
      } catch (e) {
        if (!isStaleOpen(e)) toast("Could not start a run: " + errText(e));
      }
    },
    [openSessionInner],
  );

  const handlePickFolder = useCallback(
    async (folder: string) => {
      const res = await api<{ project: ProjectRec; state: AppState }>("/api/projects", { body: { path: folder } });
      setState(res.state);
      setFallbackProjectId(res.project.id);
      setWorkspaceOpen(false);
      setNewRunOpen(false);
      const latest = res.state.sessions.filter((s) => s.projectId === res.project.id).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (latest) {
        try {
          await openSessionInner(latest.id);
        } catch (e) {
          if (!isStaleOpen(e)) throw e;
        }
      } else await handleNewSession(res.project.id);
      toast(res.project.name + " opened");
    },
    [openSessionInner, handleNewSession],
  );

  const handleSelectProject = useCallback(
    async (p: ProjectRec) => {
      setWorkspaceOpen(false);
      setFallbackProjectId(p.id);
      const list = stateRef.current?.sessions || [];
      const latest = list.filter((s) => s.projectId === p.id).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (latest) {
        try {
          await openSessionInner(latest.id);
        } catch (e) {
          if (!isStaleOpen(e)) toast("Could not open run: " + errText(e));
        }
      } else {
        // Consistent with the recents row: selecting an empty project opens a fresh
        // run there instead of dropping back to the folder picker.
        await handleNewSession(p.id).catch(() => undefined);
      }
    },
    [openSessionInner, handleNewSession],
  );

  const handleOpenProject = useCallback(
    async (p: ProjectRec) => {
      setFallbackProjectId(p.id);
      const list = stateRef.current?.sessions || [];
      const latest = list.filter((s) => s.projectId === p.id).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (latest) {
        try {
          await openSessionInner(latest.id);
        } catch (e) {
          if (!isStaleOpen(e)) toast("Could not open run: " + errText(e));
        }
      } else await handleNewSession(p.id);
    },
    [openSessionInner, handleNewSession],
  );

  const handleRenameSession = useCallback(async (id: string, title: string) => {
    const res = await api<{ ok: boolean; title: string }>("/api/sessions/" + encodeURIComponent(id) + "/rename", { body: { title } });
    if (res && res.ok === false) throw new Error("The server did not rename the run.");
    const nextTitle = (res?.title || title).trim() || title.trim();
    setState((prev) => {
      if (!prev) return prev;
      const cur = prev.sessions.find((x) => x.id === id);
      if (!cur) return prev;
      return { ...prev, sessions: upsertSession(prev.sessions, { ...cur, title: nextTitle, updatedAt: Date.now() }) };
    });
    if (activeSessionRef.current === id) {
      setTranscript((t) => ({ ...t, title: nextTitle }));
    }
    toast("Run renamed");
  }, []);

  const handleRemoveSession = useCallback(
    async (id: string) => {
      const prev = stateRef.current;
      const target = prev?.sessions.find((s) => s.id === id) || null;
      const wasActive = activeSessionRef.current === id;
      const projectId = target?.projectId || fallbackProjectId;
      const next =
        wasActive && projectId
          ? (prev?.sessions || [])
              .filter((s) => s.id !== id && s.projectId === projectId)
              .sort((a, b) => b.updatedAt - a.updatedAt)[0] || null
          : null;
      await api("/api/sessions/" + encodeURIComponent(id) + "/remove", { body: {} });
      let openError: string | null = null;
      if (wasActive && next) {
        // Let a late removal broadcast arrive without cancelling the replacement open.
        activeSessionRef.current = null;
        try {
          await openSessionInner(next.id);
        } catch (e) {
          if (!isStaleOpen(e)) {
            openError = errText(e);
            clearActiveSession();
          }
        }
      } else if (wasActive) {
        clearActiveSession();
        if (projectId) setFallbackProjectId(projectId);
      }
      setState((s) => (s ? { ...s, sessions: s.sessions.filter((x) => x.id !== id) } : s));
      toast(target?.title ? "Removed run " + target.title : "Run removed");
      if (openError) toast("Could not open the next run: " + openError);
    },
    [clearActiveSession, fallbackProjectId, openSessionInner],
  );

  const handleRemoveProject = useCallback(
    async (projectId: string) => {
      const before = stateRef.current;
      const activeId = activeSessionRef.current;
      const activeBelonged = !!activeId && !!before?.sessions.some((s) => s.id === activeId && s.projectId === projectId);
      const removedName = before?.projects.find((p) => p.id === projectId)?.name;
      await api("/api/projects/" + encodeURIComponent(projectId) + "/remove", { body: {} });
      const fresh = await api<AppState>("/api/state");
      setState(fresh);
      if (activeId && (activeBelonged || !fresh.sessions.some((s) => s.id === activeId))) {
        clearActiveSession();
      }
      setFallbackProjectId((prev) => {
        if (prev && prev !== projectId && fresh.projects.some((p) => p.id === prev)) return prev;
        return fresh.projects[0]?.id ?? null;
      });
      toast(removedName ? "Removed workspace " + removedName : "Workspace removed");
    },
    [clearActiveSession],
  );

  return {
    clearActiveSession,
    handleNewSession,
    handlePickFolder,
    handleSelectProject,
    handleOpenProject,
    handleRenameSession,
    handleRemoveSession,
    handleRemoveProject,
  };
}
