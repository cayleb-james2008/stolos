import { lazy, Suspense, type Dispatch, type SetStateAction } from "react";
import { Toaster } from "sonner";
import type { AppState, FleetEvent, ProjectRec, PromptImage, SessionRec } from "@/lib/types";
import type { PermissionReq, Transcript as TranscriptState } from "@/lib/reduce";
import { Sidebar } from "@/ide/Sidebar";
import { TopBar } from "@/ide/TopBar";
import { StartPlate } from "@/ide/StartPlate";
import type { PaletteCommand } from "@/ide/dialogs/PaletteDialog";
import type { AppTheme } from "@/ide/useAppTheme";

const ChatHeader = lazy(() => import("@/ide/ChatHeader").then((m) => ({ default: m.ChatHeader })));
const Transcript = lazy(() => import("@/ide/Transcript").then((m) => ({ default: m.Transcript })));
const Composer = lazy(() => import("@/ide/Composer").then((m) => ({ default: m.Composer })));
const PermissionCard = lazy(() => import("@/ide/PermissionCard").then((m) => ({ default: m.PermissionCard })));
const RightRail = lazy(() => import("@/ide/RightRail").then((m) => ({ default: m.RightRail })));
import { AppDialogs } from "@/ide/AppDialogs";
import { resolveHome } from "@/lib/format";
import { permissionModeLabel, resolvePermissionMode } from "@/lib/permission-mode";

export type AppScreenProps = {
  state: AppState;
  disconnected: boolean;
  activeSessionId: string | null;
  activeProjectId: string | null;
  activeSession: SessionRec | null;
  activeProject: ProjectRec | null;
  transcript: TranscriptState;
  hasEarlier: boolean;
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
  onReplayEvent: (seq: number) => void;
  replayFocus: FleetEvent | null;
  onCloseReplayEvent: () => void;
  perm: PermissionReq | null;
  busyPerm: boolean;
  draft: string;
  draftImages: PromptImage[];
  busySend: boolean;
  modelLabel: string;
  composerCommands: Array<{ name: string; description?: string }>;
  appTheme: AppTheme;
  paletteOpen: boolean;
  workspaceOpen: boolean;
  newRunOpen: boolean;
  settingsOpen: boolean;
  retroOpen: boolean;
  manageSession: SessionRec | null;
  manageProject: ProjectRec | null;
  commands: PaletteCommand[];
  setPaletteOpen: Dispatch<SetStateAction<boolean>>;
  setWorkspaceOpen: Dispatch<SetStateAction<boolean>>;
  setNewRunOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setRetroOpen: Dispatch<SetStateAction<boolean>>;
  setManageSessionId: Dispatch<SetStateAction<string | null>>;
  setDraft: Dispatch<SetStateAction<string>>;
  setDraftImages: Dispatch<SetStateAction<PromptImage[]>>;
  openSessionUi: (id: string) => Promise<void>;
  handleSelectProject: (p: ProjectRec) => Promise<void>;
  handlePickFolder: (folder: string) => Promise<void>;
  handleNewSession: (projectId: string) => Promise<void>;
  handleRemoveProject: (projectId: string) => Promise<void>;
  handleRenameSession: (id: string, title: string) => Promise<void>;
  handleRemoveSession: (id: string) => Promise<void>;
  handleOpenProject: (p: ProjectRec) => Promise<void>;
  handleStop: () => Promise<void>;
  sendText: (text: string, images?: PromptImage[]) => Promise<boolean>;
  handlePermission: (optionId: string | null, grantReversible?: boolean) => Promise<void>;
  handleSend: () => Promise<void>;
  handleComposerCommand: (name: string) => void;
  handleCompact: () => Promise<boolean>;
  handleSetConfig: (configId: string, value: string) => Promise<void>;
  handleSetVaultPath: (vaultPath: string) => Promise<void>;
  insertSkill: (name: string) => void;
};

export function AppScreen(props: AppScreenProps) {
  const {
    state,
    disconnected,
    activeSessionId,
    activeProjectId,
    activeSession,
    activeProject,
    transcript,
    hasEarlier,
    loadingEarlier,
    onLoadEarlier,
    onReplayEvent,
    replayFocus,
    onCloseReplayEvent,
    perm,
    busyPerm,
    draft,
    draftImages,
    busySend,
    modelLabel,
    composerCommands,
    appTheme,
    paletteOpen,
    workspaceOpen,
    newRunOpen,
    settingsOpen,
    retroOpen,
    manageSession,
    manageProject,
    commands,
    setPaletteOpen,
    setWorkspaceOpen,
    setNewRunOpen,
    setSettingsOpen,
    setRetroOpen,
    setManageSessionId,
    setDraft,
    setDraftImages,
    openSessionUi,
    handleSelectProject,
    handlePickFolder,
    handleNewSession,
    handleRemoveProject,
    handleRenameSession,
    handleRemoveSession,
    handleOpenProject,
    handleStop,
    sendText,
    handlePermission,
    handleSend,
    handleComposerCommand,
    handleCompact,
    handleSetConfig,
    handleSetVaultPath,
    insertSkill,
  } = props;
  const { themeMode, setThemeMode, theme } = appTheme;
  const modeLabel = permissionModeLabel(resolvePermissionMode(transcript.configOptions, activeSession, activeSession ? "ask" : "auto"));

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
    <aside className="relative z-10 hidden w-[256px] shrink-0 border-r border-hairline bg-board md:block" aria-label="Projects and sessions">
      <Sidebar {...sidebarProps} />
    </aside>

    <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden bg-canvas">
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
        <Suspense fallback={<div className="min-h-0 flex-1" />}>
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
            <ChatHeader state={state} session={activeSession} project={activeProject} transcript={transcript} onOpenSession={(id) => void openSessionUi(id)} onReplayEvent={(seq) => void onReplayEvent(seq)} />
            <section className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label="Agent chat">
              <Transcript
                transcript={transcript}
                sessionId={activeSessionId || undefined}
                onSendText={sendText}
                onStop={handleStop}
                onSuggestion={(text) => void sendText(text)}
                hasEarlier={hasEarlier}
                loadingEarlier={loadingEarlier}
                onLoadEarlier={onLoadEarlier}
                onReplayEvent={(seq) => void onReplayEvent(seq)}
                replayFocus={replayFocus}
                onCloseReplayEvent={onCloseReplayEvent}
              />
              <div className="shrink-0 border-t border-hairline bg-canvas px-4 py-4 sm:px-6">
                <div className="mx-auto w-full max-w-[820px]">
                  {disconnected ? (
                    <div role="alert" className="mb-3 rounded-lg border border-hairline bg-surface px-3 py-2 text-xs leading-5 text-ink">
                      Connection to the Fleet daemon was lost. Reconnecting automatically; your run continues on the daemon and this screen will catch up.
                    </div>
                  ) : null}
                  {perm ? (
                    <div className="mb-3">
                      <PermissionCard req={perm} busy={busyPerm} home={resolveHome(state)} mode={modeLabel} onDecide={(oid, grant) => void handlePermission(oid, grant)} />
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
                    modeHint={modeLabel}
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
        </Suspense>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
          <StartPlate state={state} onPickFolder={handlePickFolder} onOpenProject={(p) => void handleOpenProject(p)} />
        </main>
      )}
    </div>

    <AppDialogs
      state={state}
      activeProjectId={activeProjectId}
      activeSession={activeSession}
      transcript={transcript}
      themeMode={themeMode}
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
      setThemeMode={setThemeMode}
      handleSelectProject={handleSelectProject}
      handlePickFolder={handlePickFolder}
      handleNewSession={handleNewSession}
      handleRemoveProject={handleRemoveProject}
      handleRenameSession={handleRenameSession}
      handleRemoveSession={handleRemoveSession}
      handleSetConfig={handleSetConfig}
      handleSetVaultPath={handleSetVaultPath}
      onOpenSession={(id) => void openSessionUi(id)}
      insertSkill={insertSkill}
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
