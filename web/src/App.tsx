import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { AppState, FleetEvent, PromptImage } from "@/lib/types";
import { activePermission, emptyTranscript } from "@/lib/reduce";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import type { PaletteCommand } from "@/ide/dialogs/PaletteDialog";
import type { LiveTail } from "@/ide/useSessionOpen";
import { AppBootError, AppBooting } from "@/ide/AppStatus";
import { AppScreen } from "@/ide/AppScreen";
import { errText, isStaleOpen } from "@/ide/appHelpers";
import { subscribeAppEvents } from "@/ide/appEvents";
import { buildPaletteCommands } from "@/ide/paletteCommands";
import { composerCommandsFor, modelLabelFor } from "@/ide/composerOptions";
import { useAppTheme } from "@/ide/useAppTheme";
import { useRunActions } from "@/ide/useRunActions";
import { useSessionLifecycle } from "@/ide/useSessionLifecycle";
import { useSessionOpen } from "@/ide/useSessionOpen";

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
  const liveTailRef = useRef<LiveTail>({ sessionId: null, events: [] });
  const openSeqRef = useRef(0);
  const openingRef = useRef<string | null>(null);
  const draftRef = useRef("");
  const draftsRef = useRef<Map<string, string>>(new Map());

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

  const appTheme = useAppTheme();

  const { openSessionInner, openSessionUi, hasEarlier, loadingEarlier, loadEarlier } = useSessionOpen({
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
  });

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
    return subscribeAppEvents({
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
    });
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

  const {
    handleNewSession,
    handlePickFolder,
    handleSelectProject,
    handleOpenProject,
    handleRenameSession,
    handleRemoveSession,
    handleRemoveProject,
  } = useSessionLifecycle({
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
  });

  const {
    handleCompact,
    sendText,
    handleSend,
    handleStop,
    handlePermission,
    handleSetConfig,
    handleComposerCommand,
    handleCloseRuntime,
    handleRetro,
    insertSkill,
  } = useRunActions({
    activeSessionRef,
    transcriptRef,
    draftsRef,
    draft,
    draftImages,
    setDraft,
    setDraftImages,
    setBusySend,
    setBusyPerm,
    setManageSessionId,
    setSettingsOpen,
    setPaletteOpen,
    setTranscript,
    handleRenameSession,
  });

  const handleSetVaultPath = useCallback(async (vaultPath: string) => {
    const res = await api<{ settings: AppState["settings"] }>("/api/settings", { body: { vaultPath } });
    setState((prev) => (prev ? { ...prev, settings: res.settings } : prev));
    toast("Vault memory path updated");
  }, []);

  const modelLabel = useMemo(
    () => modelLabelFor(transcript.configOptions, activeSession),
    [transcript.configOptions, activeSession],
  );

  const composerCommands = useMemo(() => composerCommandsFor(transcript.commands), [transcript.commands]);

  const commands: PaletteCommand[] = useMemo(
    () =>
      buildPaletteCommands({
        state,
        activeSessionId,
        transcript,
        setNewRunOpen,
        setWorkspaceOpen,
        setSettingsOpen,
        setRetroOpen,
        handleStop,
        handleCompact,
        handleCloseRuntime,
        openSessionUi,
        handleSelectProject,
        handleSetConfig,
        insertSkill,
      }),
    [state, activeSessionId, transcript.running, transcript.configOptions, handleStop, handleCompact, handleCloseRuntime, openSessionUi, handleSelectProject, handleSetConfig, insertSkill],
  );

  if (booting) return <AppBooting />;
  if (bootError || !state) return <AppBootError message={bootError} />;

  return (
    <AppScreen
      state={state}
      disconnected={disconnected}
      activeSessionId={activeSessionId}
      activeProjectId={activeProjectId}
      activeSession={activeSession}
      activeProject={activeProject}
      transcript={transcript}
      hasEarlier={hasEarlier}
      loadingEarlier={loadingEarlier}
      onLoadEarlier={() => void loadEarlier()}
      perm={perm}
      busyPerm={busyPerm}
      draft={draft}
      draftImages={draftImages}
      busySend={busySend}
      modelLabel={modelLabel}
      composerCommands={composerCommands}
      appTheme={appTheme}
      paletteOpen={paletteOpen}
      workspaceOpen={workspaceOpen}
      newRunOpen={newRunOpen}
      settingsOpen={settingsOpen}
      retroOpen={retroOpen}
      manageSession={manageSession}
      manageProject={manageProject}
      commands={commands}
      setPaletteOpen={setPaletteOpen}
      setWorkspaceOpen={setWorkspaceOpen}
      setNewRunOpen={setNewRunOpen}
      setSettingsOpen={setSettingsOpen}
      setRetroOpen={setRetroOpen}
      setManageSessionId={setManageSessionId}
      setDraft={setDraft}
      setDraftImages={setDraftImages}
      openSessionUi={openSessionUi}
      handleSelectProject={handleSelectProject}
      handlePickFolder={handlePickFolder}
      handleNewSession={handleNewSession}
      handleRemoveProject={handleRemoveProject}
      handleRenameSession={handleRenameSession}
      handleRemoveSession={handleRemoveSession}
      handleOpenProject={handleOpenProject}
      handleStop={handleStop}
      sendText={sendText}
      handlePermission={handlePermission}
      handleSend={handleSend}
      handleComposerCommand={handleComposerCommand}
      handleCompact={handleCompact}
      handleSetConfig={handleSetConfig}
      handleSetVaultPath={handleSetVaultPath}
      handleRetro={handleRetro}
      insertSkill={insertSkill}
    />
  );
}
