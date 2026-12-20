import { maskHome, resolveHome } from "@/lib/format";
import type { AppState, ProjectRec } from "@/lib/types";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import type { PaletteCommand } from "@/ide/dialogs/PaletteDialog";

export type PaletteCommandDeps = {
  state: AppState | null;
  activeSessionId: string | null;
  transcript: Pick<TranscriptState, "running" | "configOptions">;
  setNewRunOpen: (open: boolean) => void;
  setWorkspaceOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setRetroOpen: (open: boolean) => void;
  handleStop: () => Promise<void>;
  handleCompact: () => Promise<boolean>;
  handleCloseRuntime: () => Promise<void>;
  openSessionUi: (id: string) => Promise<void>;
  handleSelectProject: (p: ProjectRec) => Promise<void>;
  handleSetConfig: (configId: string, value: string) => Promise<void>;
  insertSkill: (name: string) => void;
};

/** Build the command palette entries in the same order as the screen. */
export function buildPaletteCommands(input: PaletteCommandDeps): PaletteCommand[] {
  const {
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
  } = input;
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
}
