import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { api } from "@/lib/api";
import type { AppState, FleetEvent, GateResult, ProjectRec, PromptImage, SessionRec } from "@/lib/types";
import { applyEvent, emptyTranscript, activePermission } from "@/lib/reduce";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { maskHome, resolveHome } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { TopBar } from "@/ide/TopBar";
import { Sidebar } from "@/ide/Sidebar";
import { ChatHeader } from "@/ide/ChatHeader";
import { Transcript } from "@/ide/Transcript";
import { Composer } from "@/ide/Composer";
import { PermissionCard } from "@/ide/PermissionCard";
import { RightRail } from "@/ide/RightRail";
import { StartPlate } from "@/ide/StartPlate";
import { NewRunDialog, PaletteDialog, RetroDialog, RunManageDialog, SettingsDialog, WorkspaceDialog, type PaletteCommand, type ThemeMode } from "@/ide/Dialogs";
import { CrownMark } from "@/ide/Marks";

const THEME_KEY = "fleet-ide-theme";

function errText(e: unknown): string {
  return String((e as Error)?.message || e || "unknown error");
}

function staleOpenError(): Error {
  const err = new Error("stale open");
  (err as { stale?: boolean }).stale = true;
  return err;
}

function isStaleOpen(e: unknown): boolean {
  return Boolean(e && typeof e === "object" && (e as { stale?: boolean }).stale);
}

function upsertSession(list: SessionRec[], s: SessionRec): SessionRec[] {
  const found = list.some((x) => x.id === s.id);
  const next = found ? list.map((x) => (x.id === s.id ? { ...x, ...s } : x)) : [s, ...list];
  return next.sort((a, b) => b.updatedAt - a.updatedAt);
}

function verdictLabel(verdict: string): string {
  switch (verdict) {
    case "VERIFIED":
      return "VERIFIED";
    case "NEEDS_CHECK":
      return "NEEDS CHECK";
    case "FAILED":
      return "FAILED";
    case "NO_CHANGES":
      return "NO CHANGES";
    default:
      return verdict;
  }
}

function readThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === "system" || v === "light" || v === "dark") return v;
  } catch {
    // storage can be unavailable
  }
  return "system";
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [fallbackProjectId, setFallbackProjectId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptState>(emptyTranscript);
  const [draft, setDraft] = useState("");
  const [draftImages, setDraftImages] = useState<PromptImage[]>([]);
  const [disconnected, setDisconnected] = useState(false);
  const [busySend, setBusySend] = useState(false);
  const [busyPerm, setBusyPerm] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>(readThemeMode);
  const [systemDark, setSystemDark] = useState(() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)").matches : false));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [newRunOpen, setNewRunOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [retroOpen, setRetroOpen] = useState(false);
  const [manageSessionId, setManageSessionId] = useState<string | null>(null);

  const stateRef = useRef<AppState | null>(null);
  const transcriptRef = useRef<TranscriptState>(transcript);
  const activeSessionRef = useRef<string | null>(null);
  const bufferRef = useRef<FleetEvent[]>([]);
  const openSeqRef = useRef(0);
  const openingRef = useRef<string | null>(null);
  const draftRef = useRef("");
  const draftsRef = useRef<Map<string, string>>(new Map());

  const theme: "light" | "dark" = themeMode === "system" ? (systemDark ? "dark" : "light") : themeMode;

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  // Proof sheets (transcript cards + header) offer a one-click follow-up prompt; the
  // composer draft is the user's to review and send.
  useEffect(() => {
    const onAskVerify = (e: Event) => {
      const text = (e as CustomEvent).detail;
      if (typeof text !== "string" || !text) return;
      draftRef.current = text;
      setDraft(text);
      toast("Verify prompt ready in the composer — press Enter to send.");
    };
    window.addEventListener("fleet:ask-verify", onAskVerify);
    return () => window.removeEventListener("fleet:ask-verify", onAskVerify);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-world", "fleet");
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, themeMode);
    } catch {
      // ignore
    }
  }, [themeMode]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const s = await api<AppState>("/api/state");
        if (cancelled) return;
        setState(s);
        const latest = [...s.sessions].sort((a, b) => b.updatedAt - a.updatedAt)[0];
        if (latest) {
          setFallbackProjectId(latest.projectId);
          await openSessionInner(latest.id);
        } else if (s.projects[0]) {
          setFallbackProjectId(s.projects[0].id);
        }
      } catch (e) {
        if (!cancelled && !isStaleOpen(e)) setBootError(errText(e));
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openSessionInner]);

  useEffect(() => {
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

      if (ev.type === "session.removed") {
        const id = String(ev.data?.id || ev.sessionId || "");
        if (id) {
          draftsRef.current.delete(id);
          setState((prev) => (prev ? { ...prev, sessions: prev.sessions.filter((x) => x.id !== id) } : prev));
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
  }, [openSessionInner]);

  useEffect(() => {
    document.title = transcript.title ? "Fleet — " + transcript.title : "Fleet — Agentic IDE";
  }, [transcript.title]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const activeSession = state ? state.sessions.find((s) => s.id === activeSessionId) || null : null;
  const activeProjectId = activeSession?.projectId || fallbackProjectId;
  const activeProject = state && activeProjectId ? state.projects.find((p) => p.id === activeProjectId) || null : null;
  const manageSession = state && manageSessionId ? state.sessions.find((s) => s.id === manageSessionId) || null : null;
  const manageProject = state && manageSession ? state.projects.find((p) => p.id === manageSession.projectId) || null : null;
  const perm = activePermission(transcript);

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

  const handleCompact = useCallback(async (): Promise<boolean> => {
    const sid = activeSessionRef.current;
    if (!sid) return false;
    toast("Compacting the run context");
    try {
      await api("/api/sessions/" + encodeURIComponent(sid) + "/compact", { body: {} });
      toast("Context compacted for the next turn");
      return true;
    } catch (e) {
      toast("Compact failed: " + errText(e));
      return false;
    }
  }, []);

  const sendText = useCallback(
    async (text: string, images: PromptImage[] = []) => {
      const clean = text.trim();
      const sid = activeSessionRef.current;
      if ((!clean && !images.length) || !sid) return false;
      const runningNow = transcriptRef.current.running;
      if (runningNow && images.length) {
        toast("Images can only be sent with a new prompt, not a steer.");
        return false;
      }
      if (!runningNow && !images.length) {
        const cmd = /^\/([A-Za-z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(clean);
        if (cmd) {
          const name = cmd[1].toLowerCase();
          const arg = (cmd[2] || "").trim();
          if (name === "compact" && !arg) {
            setBusySend(true);
            try {
              return await handleCompact();
            } finally {
              setBusySend(false);
            }
          }
          if (name === "rename") {
            if (!arg) {
              setManageSessionId(sid);
              return true;
            }
            try {
              await handleRenameSession(sid, arg);
              return true;
            } catch (e) {
              toast("Rename failed: " + errText(e));
              return false;
            }
          }
        }
      }
      setBusySend(true);
      try {
        if (runningNow) {
          await api("/api/sessions/" + encodeURIComponent(sid) + "/steer", { body: { text: clean } });
        } else {
          await api("/api/sessions/" + encodeURIComponent(sid) + "/prompt", {
            body: { text: clean, ...(images.length ? { images } : {}) },
          });
        }
        return true;
      } catch (e) {
        toast("Send failed: " + errText(e));
        return false;
      } finally {
        setBusySend(false);
      }
    },
    [handleCompact, handleRenameSession],
  );

  const handleSend = useCallback(async () => {
    const ok = await sendText(draft, draftImages);
    if (ok) {
      const sid = activeSessionRef.current;
      if (sid) draftsRef.current.delete(sid);
      setDraft("");
      setDraftImages([]);
    }
  }, [draft, draftImages, sendText]);

  const handleStop = useCallback(async () => {
    const sid = activeSessionRef.current;
    if (!sid) return;
    try {
      await api("/api/sessions/" + encodeURIComponent(sid) + "/cancel", { body: {} });
      toast("Stopping the running turn");
    } catch (e) {
      toast("Stop failed: " + errText(e));
    }
  }, []);

  const handlePermission = useCallback(async (optionId: string | null) => {
    const sid = activeSessionRef.current;
    const req = activePermission(transcriptRef.current);
    if (!sid || !req) return;
    setBusyPerm(true);
    try {
      await api("/api/sessions/" + encodeURIComponent(sid) + "/permission", { body: { requestId: req.requestId, optionId } });
    } catch (e) {
      toast("Approval failed: " + errText(e));
    } finally {
      setBusyPerm(false);
    }
  }, []);

  const handleSetConfig = useCallback(async (configId: string, value: string) => {
    const sid = activeSessionRef.current;
    if (!sid) {
      toast("Open a run before changing the model");
      return;
    }
    try {
      const res = await api<{ configOptions: TranscriptState["configOptions"] }>("/api/sessions/" + encodeURIComponent(sid) + "/config", {
        body: { configId, value },
      });
      if (res?.configOptions) setTranscript((t) => ({ ...t, configOptions: res.configOptions }));
    } catch (e) {
      toast("Setting failed: " + errText(e));
    }
  }, []);

  const handleComposerCommand = useCallback(
    (name: string) => {
      if (name === "compact") {
        setDraft("");
        void handleCompact();
        return;
      }
      if (name === "rename") {
        setDraft("/rename ");
        return;
      }
      setDraft("/" + name + " ");
    },
    [handleCompact],
  );

  const handleCloseRuntime = useCallback(async () => {
    const sid = activeSessionRef.current;
    if (!sid) return;
    try {
      await api("/api/sessions/" + encodeURIComponent(sid) + "/close", { body: {} });
      toast("Engine disconnected. The next prompt resumes the session.");
    } catch (e) {
      toast("Disconnect failed: " + errText(e));
    }
  }, []);

  const handleRetro = useCallback(async (note: string) => {
    const sid = activeSessionRef.current;
    try {
      const url = sid ? "/api/sessions/" + encodeURIComponent(sid) + "/retro" : "/api/lessons";
      const res = await api<{ ok: boolean; output: string }>(url, { body: { note } });
      if (res.ok) toast("Lesson recorded in the Fleet vault");
      return res;
    } catch (e) {
      return { ok: false, output: errText(e) };
    }
  }, []);

  const insertSkill = useCallback((name: string) => {
    setDraft((d) => (d.trim() ? "$" + name + " " + d : "$" + name + " "));
    setSettingsOpen(false);
    setPaletteOpen(false);
    toast("Skill $" + name + " placed at the start of the prompt");
  }, []);

  const modelLabel = useMemo(() => {
    const cfg = transcript.configOptions;
    const m = cfg.find((o) => o.id === "model")?.currentValue || activeSession?.model || "";
    const p = cfg.find((o) => o.id === "provider")?.currentValue || activeSession?.provider || "";
    if (!m) return "";
    return (p ? p + " / " : "") + m;
  }, [transcript.configOptions, activeSession]);

  const composerCommands = useMemo(() => {
    const map = new Map<string, { name: string; description?: string }>();
    map.set("compact", { name: "compact", description: "Compact the run context" });
    map.set("rename", { name: "rename", description: "Rename this run" });
    for (const c of transcript.commands) {
      if (!c || typeof c.name !== "string" || !c.name.trim()) continue;
      const prev = map.get(c.name);
      map.set(c.name, { name: c.name, description: c.description || prev?.description });
    }
    return [...map.values()];
  }, [transcript.commands]);

  const commands: PaletteCommand[] = useMemo(() => {
    const out: PaletteCommand[] = [];
    const s = state;
    if (!s) return out;
    const home = resolveHome(s);
    out.push({ id: "new-run", group: "Run", label: "Start a new run", hint: "pick a workspace", run: () => setNewRunOpen(true) });
    out.push({ id: "workspaces", group: "Run", label: "Switch or add a workspace", hint: "folders on this machine", run: () => setWorkspaceOpen(true) });
    out.push({ id: "settings", group: "Run", label: "Open settings", hint: "theme, model, method, skills", run: () => setSettingsOpen(true) });
    out.push({ id: "retro", group: "Run", label: "Record a lesson for the next run", hint: "fleet lessons", run: () => setRetroOpen(true) });
    if (activeSessionId) {
      if (transcript.running) out.push({ id: "stop", group: "Run", label: "Stop the running turn", hint: "Escape also stops it", run: () => void handleStop() });
      out.push({ id: "compact", group: "Run", label: "Compact context", hint: "summarise older turns", run: () => void handleCompact() });
      out.push({ id: "close", group: "Run", label: "Disconnect the engine", hint: "resumes on the next prompt", run: () => void handleCloseRuntime() });
    }
    for (const run of s.sessions) {
      const p = s.projects.find((x) => x.id === run.projectId);
      out.push({
        id: "run:" + run.id,
        group: "Sessions",
        label: run.title || "Untitled run",
        hint: (p?.name || "workspace") + " / " + run.turns + (run.turns === 1 ? " turn" : " turns"),
        run: () => void openSessionUi(run.id),
      });
    }
    for (const p of s.projects) {
      out.push({ id: "ws:" + p.id, group: "Projects", label: "Open " + p.name, hint: maskHome(p.path, home), run: () => void handleSelectProject(p) });
    }
    for (const opt of transcript.configOptions) {
      const group = opt.id === "model" ? "Model" : opt.id === "provider" ? "Provider" : opt.id === "mode" ? "Permission mode" : "Config";
      for (const o of opt.options || []) {
        out.push({
          id: "cfg:" + opt.id + ":" + o.value,
          group,
          label: (opt.currentValue === o.value ? "Current " : "") + (o.name || o.value),
          hint: o.description || o.value,
          run: () => void handleSetConfig(opt.id, o.value),
        });
      }
    }
    for (const sk of s.skills) {
      out.push({
        id: "skill:" + sk.name,
        group: "Skills",
        label: "$" + sk.name,
        hint: (sk.description || "").slice(0, 72),
        run: () => insertSkill(sk.name),
      });
    }
    return out;
  }, [state, activeSessionId, transcript.running, transcript.configOptions, handleStop, handleCompact, handleCloseRuntime, openSessionUi, handleSelectProject, handleSetConfig, insertSkill]);

  if (booting) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas" role="status" aria-label="Loading Fleet">
        <div className="flex items-center gap-2.5">
          <CrownMark size={20} />
          <span className="text-sm text-ink-2">Opening Fleet</span>
        </div>
      </div>
    );
  }

  if (bootError || !state) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas p-6">
        <div className="max-w-[440px] rounded-xl border border-hairline bg-surface p-5">
          <h1 className="text-[18px] font-semibold text-ink">Fleet cannot reach its local daemon</h1>
          <p className="mt-2 text-sm leading-5 text-ink-2">{bootError || "No state came back from the server."}</p>
          <p className="mt-1.5 text-sm leading-5 text-ink-2">
            Start it with <code className="rounded bg-track px-1 py-0.5 font-mono text-xs text-ink">fleet-ide serve</code>, then try again.
          </p>
          <Button variant="default" className="mt-4" onClick={() => location.reload()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const sidebarProps = {
    state,
    disconnected,
    activeSessionId,
    activeProjectId,
    onOpenSession: (id: string) => void openSessionUi(id),
    onManageSession: (id: string) => setManageSessionId(id),
    onSelectProject: (p: ProjectRec) => void handleSelectProject(p),
    onOpenWorkspaces: () => setWorkspaceOpen(true),
    onNewRun: () => setNewRunOpen(true),
    onOpenPalette: () => setPaletteOpen(true),
    onOpenRetro: () => setRetroOpen(true),
    onOpenSettings: () => setSettingsOpen(true),
  };

  return (
    <div className="relative flex h-full overflow-hidden bg-canvas text-ink">
      <div className="kairos-grid pointer-events-none absolute inset-0" aria-hidden="true" />
      <aside className="relative z-10 hidden w-[256px] shrink-0 border-r border-hairline md:block" aria-label="Projects and sessions">
        <Sidebar {...sidebarProps} />
      </aside>

      <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar
          state={state}
          disconnected={disconnected}
          activeSessionId={activeSessionId}
          activeProjectId={activeProjectId}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenSession={(id) => void openSessionUi(id)}
          onManageSession={(id) => setManageSessionId(id)}
          onSelectProject={(p) => void handleSelectProject(p)}
          onOpenWorkspaces={() => setWorkspaceOpen(true)}
          onNewRun={() => setNewRunOpen(true)}
          onOpenRetro={() => setRetroOpen(true)}
        />

        {activeSession ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
              <ChatHeader state={state} session={activeSession} project={activeProject} transcript={transcript} />
              <section className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label="Agent chat">
                <Transcript
                  transcript={transcript}
                  onSendText={sendText}
                  onStop={handleStop}
                  onSuggestion={(text) => void sendText(text)}
                />
                <div className="shrink-0 border-t border-hairline bg-transparent px-4 pb-4 pt-3 sm:px-6">
                  <div className="mx-auto w-full max-w-[820px]">
                    {disconnected ? (
                      <div role="alert" className="mb-2.5 rounded-lg border border-hairline bg-surface px-3 py-2 text-xs text-ink">
                        Connection to the Fleet daemon was lost — reconnecting automatically. Your run continues on the daemon; this screen will catch up when it reconnects.
                      </div>
                    ) : null}
                    {perm ? (
                      <div className="mb-2.5">
                        <PermissionCard req={perm} busy={busyPerm} home={resolveHome(state)} onDecide={(oid) => void handlePermission(oid)} />
                      </div>
                    ) : null}
                    <Composer
                      value={draft}
                      onChange={setDraft}
                      onSend={() => void handleSend()}
                      onStop={() => void handleStop()}
                      onOpenPalette={() => setPaletteOpen(true)}
                      onCommand={handleComposerCommand}
                      commands={composerCommands}
                      running={transcript.running}
                      busy={busySend}
                      blocked={!activeSessionId || disconnected}
                      modelHint={modelLabel}
                      images={draftImages}
                      onAddImages={(imgs) => setDraftImages((cur) => [...cur, ...imgs].slice(0, 4))}
                      onRemoveImage={(index) => setDraftImages((cur) => cur.filter((_, i) => i !== index))}
                    />
                  </div>
                </div>
              </section>
            </main>
            <RightRail state={state} session={activeSession} transcript={transcript} onCompact={() => void handleCompact()} />
          </div>
        ) : (
          <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
            <StartPlate state={state} onPickFolder={handlePickFolder} onOpenProject={(p) => void handleOpenProject(p)} />
          </main>
        )}
      </div>

      <PaletteDialog open={paletteOpen} onOpenChange={setPaletteOpen} commands={commands} />
      <WorkspaceDialog
        open={workspaceOpen}
        onOpenChange={setWorkspaceOpen}
        state={state}
        activeProjectId={activeProjectId}
        onSelectProject={(p) => void handleSelectProject(p)}
        onPickFolder={handlePickFolder}
        onRemoveProject={handleRemoveProject}
      />
      <NewRunDialog
        open={newRunOpen}
        onOpenChange={setNewRunOpen}
        state={state}
        activeProjectId={activeProjectId}
        onStart={handleNewSession}
      />
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        state={state}
        transcript={transcript}
        session={activeSession}
        themeMode={themeMode}
        onThemeMode={setThemeMode}
        onSetConfig={handleSetConfig}
        onRetro={() => {
          setSettingsOpen(false);
          setRetroOpen(true);
        }}
        onInsertSkill={insertSkill}
      />
      <RetroDialog open={retroOpen} onOpenChange={setRetroOpen} onSubmit={handleRetro} />
      <RunManageDialog
        open={!!manageSession}
        onOpenChange={(o) => {
          if (!o) setManageSessionId(null);
        }}
        session={manageSession}
        project={manageProject}
        onRename={handleRenameSession}
        onRemove={handleRemoveSession}
      />

      <Toaster
        theme={theme}
        position="bottom-right"
        toastOptions={{
          style: {
            background: "var(--surface)",
            color: "var(--ink)",
            border: "1px solid var(--hairline)",
            fontSize: "14px",
          },
        }}
      />
    </div>
  );
}
