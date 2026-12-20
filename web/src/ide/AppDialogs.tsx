import { lazy, Suspense, type Dispatch, type SetStateAction } from "react";
import type { AppState, ProjectRec, SessionRec } from "@/lib/types";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import type { PaletteCommand } from "@/ide/dialogs/PaletteDialog";
import type { ThemeMode } from "@/ide/dialogs/shared";

const PaletteDialog = lazy(() => import("@/ide/dialogs/PaletteDialog").then((m) => ({ default: m.PaletteDialog })));
const WorkspaceDialog = lazy(() => import("@/ide/dialogs/WorkspaceDialog").then((m) => ({ default: m.WorkspaceDialog })));
const NewRunDialog = lazy(() => import("@/ide/dialogs/NewRunDialog").then((m) => ({ default: m.NewRunDialog })));
const SettingsDialog = lazy(() => import("@/ide/dialogs/SettingsDialog").then((m) => ({ default: m.SettingsDialog })));
const RetroDialog = lazy(() => import("@/ide/dialogs/RetroDialog").then((m) => ({ default: m.RetroDialog })));
const RunManageDialog = lazy(() => import("@/ide/dialogs/RunManageDialog").then((m) => ({ default: m.RunManageDialog })));

export type AppDialogsProps = {
  state: AppState;
  activeProjectId: string | null;
  activeSession: SessionRec | null;
  transcript: TranscriptState;
  themeMode: ThemeMode;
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
  handleSelectProject: (p: ProjectRec) => Promise<void>;
  handlePickFolder: (folder: string) => Promise<void>;
  handleNewSession: (projectId: string) => Promise<void>;
  handleRemoveProject: (projectId: string) => Promise<void>;
  handleRenameSession: (id: string, title: string) => Promise<void>;
  handleRemoveSession: (id: string) => Promise<void>;
  handleSetConfig: (configId: string, value: string) => Promise<void>;
  handleSetVaultPath: (vaultPath: string) => Promise<void>;
  handleRetro: (note: string) => Promise<{ ok: boolean; output: string }>;
  insertSkill: (name: string) => void;
};

export function AppDialogs({
  state,
  activeProjectId,
  activeSession,
  transcript,
  themeMode,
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
  handleSelectProject,
  handlePickFolder,
  handleNewSession,
  handleRemoveProject,
  handleRenameSession,
  handleRemoveSession,
  handleSetConfig,
  handleSetVaultPath,
  handleRetro,
  insertSkill,
}: AppDialogsProps) {
  return (
    <>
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
            onSetVaultPath={handleSetVaultPath}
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
    </>
  );
}
