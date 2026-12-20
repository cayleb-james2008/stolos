import { lazy, Suspense, type Dispatch, type SetStateAction } from "react";
import { Toaster } from "sonner";
import type { AppState, ProjectRec, PromptImage, SessionRec } from "@/lib/types";
import type { PermissionReq, Transcript as TranscriptState } from "@/lib/reduce";
import { Sidebar } from "@/ide/Sidebar";
import { TopBar } from "@/ide/TopBar";
import { StartPlate } from "@/ide/StartPlate";
import type { PaletteCommand } from "@/ide/dialogs/PaletteDialog";
import type { ThemeMode } from "@/ide/dialogs/shared";

const ChatHeader = lazy(() => import("@/ide/ChatHeader").then((m) => ({ default: m.ChatHeader })));
const Transcript = lazy(() => import("@/ide/Transcript").then((m) => ({ default: m.Transcript })));
const Composer = lazy(() => import("@/ide/Composer").then((m) => ({ default: m.Composer })));
const PermissionCard = lazy(() => import("@/ide/PermissionCard").then((m) => ({ default: m.PermissionCard })));
const RightRail = lazy(() => import("@/ide/RightRail").then((m) => ({ default: m.RightRail })));
const PaletteDialog = lazy(() => import("@/ide/dialogs/PaletteDialog").then((m) => ({ default: m.PaletteDialog })));
const WorkspaceDialog = lazy(() => import("@/ide/dialogs/WorkspaceDialog").then((m) => ({ default: m.WorkspaceDialog })));
const NewRunDialog = lazy(() => import("@/ide/dialogs/NewRunDialog").then((m) => ({ default: m.NewRunDialog })));
const SettingsDialog = lazy(() => import("@/ide/dialogs/SettingsDialog").then((m) => ({ default: m.SettingsDialog })));
const RetroDialog = lazy(() => import("@/ide/dialogs/RetroDialog").then((m) => ({ default: m.RetroDialog })));
const RunManageDialog = lazy(() => import("@/ide/dialogs/RunManageDialog").then((m) => ({ default: m.RunManageDialog })));
import { resolveHome } from "@/lib/format";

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
  perm: PermissionReq | null;
  busyPerm: boolean;
  draft: string;
  draftImages: PromptImage[];
  busySend: boolean;
  modelLabel: string;
  composerCommands: Array<{ name: string; description?: string }>;
  themeMode: ThemeMode;
  theme: "light" | "dark";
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
  setThemeMode: (mode: ThemeMode) => void;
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
  handlePermission: (optionId: string | null) => Promise<void>;
  handleSend: () => Promise<void>;
  handleComposerCommand: (name: string) => void;
  handleCompact: () => Promise<boolean>;
  handleSetConfig: (configId: string, value: string) => Promise<void>;
  handleRetro: (note: string) => Promise<{ ok: boolean; output: string }>;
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
    perm,
    busyPerm,
    draft,
    draftImages,
    busySend,
    modelLabel,
    composerCommands,
    themeMode,
    theme,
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
    setThemeMode,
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
    handleRetro,
    insertSkill,
  } = props;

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
        <Suspense fallback={<div className="min-h-0 flex-1" />}>
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
            <ChatHeader state={state} session={activeSession} project={activeProject} transcript={transcript} onOpenSession={(id) => void openSessionUi(id)} />
            <section className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label="Agent chat">
              <Transcript
                transcript={transcript}
                onSendText={sendText}
                onStop={handleStop}
                onSuggestion={(text) => void sendText(text)}
                hasEarlier={hasEarlier}
                loadingEarlier={loadingEarlier}
                onLoadEarlier={onLoadEarlier}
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
        </Suspense>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent">
          <StartPlate state={state} onPickFolder={handlePickFolder} onOpenProject={(p) => void handleOpenProject(p)} />
        </main>
      )}
    </div>

    {paletteOpen ? (
      <Suspense fallback={null}>
        <PaletteDialog open onOpenChange={setPaletteOpen} commands={commands} />
      </Suspense>
    ) : null}
    {workspaceOpen ? (
      <Suspense fallback={null}>
        <WorkspaceDialog
          open
          onOpenChange={setWorkspaceOpen}
          state={state}
          activeProjectId={activeProjectId}
          onSelectProject={(p) => void handleSelectProject(p)}
          onPickFolder={handlePickFolder}
          onRemoveProject={handleRemoveProject}
        />
      </Suspense>
    ) : null}
    {newRunOpen ? (
      <Suspense fallback={null}>
        <NewRunDialog
          open
          onOpenChange={setNewRunOpen}
          state={state}
          activeProjectId={activeProjectId}
          onStart={handleNewSession}
        />
      </Suspense>
    ) : null}
    {settingsOpen ? (
      <Suspense fallback={null}>
        <SettingsDialog
          open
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
      </Suspense>
    ) : null}
    {retroOpen ? (
      <Suspense fallback={null}>
        <RetroDialog open onOpenChange={setRetroOpen} onSubmit={handleRetro} />
      </Suspense>
    ) : null}
    {manageSession ? (
      <Suspense fallback={null}>
        <RunManageDialog
          open
          onOpenChange={(o) => {
            if (!o) setManageSessionId(null);
          }}
          session={manageSession}
          project={manageProject}
          onRename={handleRenameSession}
          onRemove={handleRemoveSession}
        />
      </Suspense>
    ) : null}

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
