import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Folder, Plus, Search, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { maskHome, resolveHome } from "@/lib/format";
import type { AppState, ConfigOption, ProjectRec, SessionRec } from "@/lib/types";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { FolderBrowser } from "./FolderBrowser";

const SHELL = "max-w-[520px] gap-3 rounded-xl border border-hairline bg-surface p-5 text-ink shadow-lift sm:rounded-xl";

function errorText(e: unknown): string {
  return String((e as Error)?.message || e || "unknown error");
}

export type ThemeMode = "system" | "light" | "dark";

/* ---------------- Workspace ---------------- */

export function WorkspaceDialog({
  open,
  onOpenChange,
  state,
  activeProjectId,
  onSelectProject,
  onPickFolder,
  onRemoveProject,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: AppState;
  activeProjectId: string | null;
  onSelectProject: (project: ProjectRec) => void;
  onPickFolder: (path: string) => Promise<void>;
  onRemoveProject: (projectId: string) => Promise<void>;
}) {
  const [browsing, setBrowsing] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const home = resolveHome(state);

  useEffect(() => {
    if (open) setBrowsing(state.projects.length === 0);
  }, [open, state.projects.length]);

  useEffect(() => {
    if (open) {
      setConfirmingId(null);
      setBusyId(null);
      setError(null);
    }
  }, [open]);

  const confirmRemove = async (p: ProjectRec) => {
    setBusyId(p.id);
    setError(null);
    try {
      await onRemoveProject(p.id);
      setConfirmingId(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={SHELL}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-title font-medium">Workspaces</DialogTitle>
          <DialogDescription className="text-sm leading-5 text-ink-2">
            {browsing ? "Folders on this machine. Fleet reads only the folder you open." : "Pick a workspace, or add another folder from this machine."}
          </DialogDescription>
        </DialogHeader>

        {browsing ? (
          <div className="space-y-2">
            {state.projects.length > 0 ? (
              <Button variant="ghost" size="sm" onClick={() => setBrowsing(false)} className="-ml-1 text-ink-2">
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Back to workspaces
              </Button>
            ) : null}
            <FolderBrowser
              onPick={async (path) => {
                await onPickFolder(path);
                setBrowsing(false);
              }}
              pickLabel="Open this workspace"
            />
          </div>
        ) : (
          <div className="space-y-3">
            <ul className="space-y-1">
              {state.projects.map((p) => {
                const active = p.id === activeProjectId;
                const confirming = confirmingId === p.id;
                const busy = busyId === p.id;
                const runCount = state.sessions.filter((s) => s.projectId === p.id).length;
                return (
                  <li key={p.id}>
                    {confirming ? (
                      <div className="rounded-lg border border-hairline bg-track p-2.5">
                        <p className="text-sm leading-5 text-ink">Remove workspace {p.name}?</p>
                        <p className="mt-0.5 text-xs leading-5 text-ink-3">
                          This removes the workspace and its {runCount} {runCount === 1 ? "run" : "runs"} from Fleet. The folder on disk is not deleted.
                        </p>
                        {error ? (
                          <p role="alert" className="mt-1.5 text-xs leading-5 text-destructive-foreground">
                            {error}
                          </p>
                        ) : null}
                        <div className="mt-2 flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="xs"
                            autoFocus
                            disabled={busy}
                            onClick={() => {
                              setConfirmingId(null);
                              setError(null);
                            }}
                            className="bg-surface text-ink"
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="destructive-outline"
                            size="xs"
                            loading={busy}
                            disabled={busy}
                            onClick={() => void confirmRemove(p)}
                          >
                            Remove workspace
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          aria-current={active ? "true" : undefined}
                          onClick={() => onSelectProject(p)}
                          className={cn(
                            "h-auto min-h-11 min-w-0 flex-1 justify-start gap-2 whitespace-normal px-2.5 py-2 text-left text-sm font-normal",
                            active ? "bg-track text-ink hover:bg-track" : "text-ink-2",
                          )}
                        >
                          <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium text-ink">{p.name}</span>
                            <span className="block truncate font-mono text-xs leading-5 text-ink-3">{maskHome(p.path, home)}</span>
                          </span>
                          {active ? <Check className="size-4 shrink-0 text-blue" aria-hidden="true" /> : null}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={"Remove workspace " + p.name}
                          title="Remove workspace"
                          onClick={() => {
                            setConfirmingId(p.id);
                            setError(null);
                          }}
                          className="shrink-0 text-ink-3"
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <Button variant="outline" onClick={() => setBrowsing(true)} className="w-full bg-track/50 text-ink">
              <Plus className="size-4" aria-hidden="true" />
              Add a folder
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- New run ---------------- */

export function NewRunDialog({
  open,
  onOpenChange,
  state,
  activeProjectId,
  onStart,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: AppState;
  activeProjectId: string | null;
  onStart: (projectId: string) => Promise<void>;
}) {
  const fallback = activeProjectId || state.projects[0]?.id || null;
  const [selected, setSelected] = useState<string | null>(fallback);
  const [busy, setBusy] = useState(false);
  const home = resolveHome(state);

  useEffect(() => {
    if (open) {
      setSelected(fallback);
      setBusy(false);
    }
  }, [open, fallback]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={SHELL}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-title font-medium">Start a run</DialogTitle>
          <DialogDescription className="text-sm leading-5 text-ink-2">
            Fleet opens a fresh channel in the workspace you pick. Nothing runs until you send a goal.
          </DialogDescription>
        </DialogHeader>

        {state.projects.length === 0 ? (
          <p className="text-sm leading-5 text-ink-2">Add a workspace first, then start a run inside it.</p>
        ) : (
          <ul className="space-y-1">
            {state.projects.map((p) => {
              const chosen = p.id === selected;
              return (
                <li key={p.id}>
                  <Button
                    variant="ghost"
                    aria-pressed={chosen}
                    onClick={() => setSelected(p.id)}
                    className={cn(
                      "h-auto min-h-11 w-full justify-start gap-2 whitespace-normal px-2.5 py-2 text-left text-sm font-normal",
                      chosen ? "bg-track text-ink hover:bg-track" : "text-ink-2",
                    )}
                  >
                    <Folder className="size-4 shrink-0 text-icon" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{p.name}</span>
                      <span className="block truncate font-mono text-xs leading-5 text-ink-3">{maskHome(p.path, home)}</span>
                    </span>
                    {chosen ? <Check className="size-4 shrink-0 text-blue" aria-hidden="true" /> : null}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="bg-track/50 text-ink">
            Cancel
          </Button>
          <Button
            variant="default"
            
            disabled={!selected || busy}
            onClick={async () => {
              if (!selected) return;
              setBusy(true);
              try {
                await onStart(selected);
              } finally {
                setBusy(false);
              }
            }}
          >
            Start run
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Settings ---------------- */

function FreeValueOption({
  label,
  hint,
  option,
  onSetConfig,
}: {
  label: string;
  hint: string;
  option: ConfigOption;
  onSetConfig: (configId: string, value: string) => Promise<void>;
}) {
  const [value, setValue] = useState(option.currentValue || "");
  useEffect(() => {
    setValue(option.currentValue || "");
  }, [option.currentValue]);
  return (
    <div>
      <h3 className="text-sm font-medium text-ink">{label}</h3>
      <p className="mt-0.5 text-xs leading-5 text-ink-3">{hint}</p>
      <div className="mt-2 flex items-center gap-2">
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={label}
          className="h-8 text-sm"
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => void onSetConfig(option.id, value)}
          disabled={!value.trim()}
          className="bg-track/50 text-ink"
        >
          Apply
        </Button>
      </div>
    </div>
  );
}

function OptionRows({
  label,
  hint,
  option,
  onSetConfig,
}: {
  label: string;
  hint: string;
  option: ConfigOption | undefined;
  onSetConfig: (configId: string, value: string) => Promise<void>;
}) {
  if (!option) return null;
  if (!option.options?.length) {
    return <FreeValueOption label={label} hint={hint} option={option} onSetConfig={onSetConfig} />;
  }
  return (
    <div>
      <h3 className="text-sm font-medium text-ink">{label}</h3>
      <p className="mt-0.5 text-xs leading-5 text-ink-3">{hint}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {option.options.map((o) => {
          const current = option.currentValue === o.value;
          return (
            <Button
              key={o.value}
              size="sm"
              variant={current ? "default" : "outline"}
              aria-pressed={current}
              onClick={() => void onSetConfig(option.id, o.value)}
              className={cn(current ? "" : "bg-track/50 text-ink")}
              title={o.description || o.value}
            >
              {current ? <Check className="size-3.5" aria-hidden="true" /> : null}
              {o.name || o.value}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

export function SettingsDialog({
  open,
  onOpenChange,
  state,
  transcript,
  session,
  themeMode,
  onThemeMode,
  onSetConfig,
  onRetro,
  onInsertSkill,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: AppState;
  transcript: TranscriptState;
  session: SessionRec | null;
  themeMode: ThemeMode;
  onThemeMode: (mode: ThemeMode) => void;
  onSetConfig: (configId: string, value: string) => Promise<void>;
  onRetro: () => void;
  onInsertSkill: (name: string) => void;
}) {
  const [q, setQ] = useState("");
  useEffect(() => {
    if (!open) setQ("");
  }, [open]);

  const cfg = transcript.configOptions;
  const provider = cfg.find((o) => o.id === "provider");
  const model = cfg.find((o) => o.id === "model");
  const mode = cfg.find((o) => o.id === "mode");
  const modeOptions = mode?.options?.length ? mode.options : [
    { value: "ask", name: "Ask" },
    { value: "auto", name: "Auto" },
    { value: "full-access", name: "Full access" },
  ];
  const currentMode = mode?.currentValue || session?.mode || "ask";

  const filteredSkills = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return state.skills;
    return state.skills.filter((s) => (s.name + " " + s.description).toLowerCase().includes(needle));
  }, [q, state.skills]);

  const themes: Array<{ v: ThemeMode; label: string }> = [
    { v: "system", label: "System" },
    { v: "light", label: "Paper" },
    { v: "dark", label: "Night" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[580px] gap-3 rounded-xl border border-hairline bg-surface p-5 text-ink shadow-lift sm:rounded-xl">
        <DialogHeader className="text-left">
          <DialogTitle className="text-title font-medium">Settings</DialogTitle>
          <DialogDescription className="text-sm leading-5 text-ink-2">
            Theme, model, permission mode, the always-on method and the skills Fleet can load.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="appearance">
          <TabsList variant="underline" aria-label="Settings sections">
            <TabsTab value="appearance">Appearance</TabsTab>
            <TabsTab value="model">Model</TabsTab>
            <TabsTab value="method">Method</TabsTab>
            <TabsTab value="skills">
              Skills <Badge size="sm" variant="secondary">{state.skills.length}</Badge>
            </TabsTab>
          </TabsList>

          <TabsPanel value="appearance" className="space-y-4 pt-3">
            <div>
              <h3 className="text-sm font-medium text-ink">Theme</h3>
              <p className="mt-0.5 text-xs leading-5 text-ink-3">
                System is the default and follows your desktop scheme. Paper is the light theme; Night is the dark one.
              </p>
              <SegmentedControl aria-label="Theme" className="mt-2">
                {themes.map((t) => (
                  <SegmentedControlItem
                    key={t.v}
                    size="sm"
                    aria-pressed={themeMode === t.v}
                    data-checked={themeMode === t.v ? "" : undefined}
                    onClick={() => onThemeMode(t.v)}
                  >
                    {t.label}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
            <div className="rounded-lg border border-hairline bg-track p-3 text-xs leading-5 text-ink-2">
              This app is local-first. The daemon listens on 127.0.0.1:4780, decisions stay on this machine, and state lives in ~/.local/share/fleet-ide. The gate marks a run verified only when a real check (a test, build, lint, typecheck or script) passed after its last edit.
            </div>
          </TabsPanel>

          <TabsPanel value="model" className="space-y-4 pt-3">
            <OptionRows
              label="Provider"
              hint="The engine connection fx uses for this session."
              option={provider}
              onSetConfig={onSetConfig}
            />
            <OptionRows
              label="Model"
              hint={session ? "Model for this run. Switching applies from the next step." : "Open a run to switch models."}
              option={model}
              onSetConfig={onSetConfig}
            />
            <div>
              <h3 className="text-sm font-medium text-ink">Permission mode</h3>
              <p className="mt-0.5 text-xs leading-5 text-ink-3">
                Ask stops before every file change and command. Auto only asks when the engine flags risk. Full access never asks.
              </p>
              <SegmentedControl aria-label="Permission mode" className="mt-2">
                {modeOptions.map((o) => (
                  <SegmentedControlItem
                    key={o.value}
                    size="sm"
                    aria-pressed={currentMode === o.value}
                    data-checked={currentMode === o.value ? "" : undefined}
                    onClick={() => void onSetConfig("mode", o.value)}
                  >
                    {o.name || o.value}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
            {cfg
              .filter((o) => !["provider", "model", "mode"].includes(o.id))
              .map((o) => (
                <OptionRows
                  key={o.id}
                  label={o.name || o.id}
                  hint={o.description || "Engine setting for this run."}
                  option={o}
                  onSetConfig={onSetConfig}
                />
              ))}
          </TabsPanel>

          <TabsPanel value="method" className="space-y-4 pt-3">
            <ol className="space-y-2.5">
              {state.method.steps.map((s, i) => (
                <li key={s.id} className="flex gap-2.5">
                  <span className="mt-0.5 w-4 shrink-0 font-mono text-xs text-ink-3">{String(i + 1).padStart(2, "0")}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-ink">{s.label}</span>
                    <span className="block text-xs leading-5 text-ink-3">{s.hint}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="rounded-lg border border-hairline bg-track p-3">
              <p className="text-xs leading-5 text-ink-2">
                These steps are written into every session prompt. When a correction repeats, record it so the next run starts smarter.
              </p>
              <Button variant="outline" size="sm" onClick={onRetro} className="mt-2 bg-track/50 text-ink">
                <Undo2 className="size-3.5" aria-hidden="true" />
                Record a lesson
              </Button>
            </div>
          </TabsPanel>

          <TabsPanel value="skills" className="space-y-3 pt-3">
            <div className="flex items-center gap-2">
              <Search className="size-4 shrink-0 text-icon" aria-hidden="true" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Filter skills"
                aria-label="Filter skills"
                className="h-8 text-sm"
              />
            </div>
            <ul className="max-h-[248px] space-y-0.5 overflow-y-auto pr-0.5">
              {filteredSkills.length === 0 ? (
                <li className="px-1 py-2 text-sm text-ink-2">No skill matches that filter.</li>
              ) : (
                filteredSkills.map((s) => (
                  <li key={s.name}>
                    <Button
                      variant="ghost"
                      onClick={() => onInsertSkill(s.name)}
                      className="h-auto min-h-9 w-full flex-col items-start gap-0 whitespace-normal px-2 py-1.5 text-left text-sm font-normal"
                    >
                      <span className="font-mono text-sm text-ink">{"$" + s.name}</span>
                      <span className="line-clamp-1 text-xs leading-5 text-ink-3">{s.description || "No description"}</span>
                    </Button>
                  </li>
                ))
              )}
            </ul>
            <p className="text-xs leading-5 text-ink-3">
              Choosing a skill puts it at the start of the prompt. Close Settings, then send the goal.
            </p>
          </TabsPanel>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Retro ---------------- */

export function RetroDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (note: string) => Promise<{ ok: boolean; output: string }>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setNote("");
      setBusy(false);
      setError(null);
    }
  }, [open]);

  const submit = async () => {
    const text = note.trim();
    if (!text) return;
    setBusy(true);
    setError(null);
    try {
      const res = await onSubmit(text);
      if (res.ok) onOpenChange(false);
      else setError(res.output || "The vault did not accept the lesson.");
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={SHELL}>
        <DialogHeader className="text-left">
          <DialogTitle className="text-title font-medium">Record a lesson</DialogTitle>
          <DialogDescription className="text-sm leading-5 text-ink-2">
            One line for the next run, written as when this happens, do that. It lands in Fleet's ranked lesson list so every future session reads it.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder="When a plan needs a new library, check its license before installing."
          aria-label="Lesson"
          className="min-h-[84px] resize-none border-hairline bg-track/40 text-sm"
        />
        {error ? <p className="text-sm leading-5 text-destructive-foreground">{error}</p> : null}
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy} className="bg-track/50 text-ink">
            Cancel
          </Button>
          <Button variant="default" onClick={() => void submit()} disabled={busy || !note.trim()} >
            <Undo2 className="size-4" aria-hidden="true" />
            Record lesson
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Run management ---------------- */

function RunManageBody({
  session,
  project,
  onRename,
  onRemove,
  onClose,
  onBusyChange,
}: {
  session: SessionRec;
  project: ProjectRec | null;
  onRename: (id: string, title: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
  onClose: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const [title, setTitle] = useState(session.title || "");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<"rename" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const markBusy = (state: "rename" | "remove" | null) => {
    setBusy(state);
    onBusyChange(state !== null);
  };

  const submitRename = async () => {
    const clean = title.trim();
    if (!clean) {
      setError("Enter a run name.");
      return;
    }
    markBusy("rename");
    setError(null);
    try {
      await onRename(session.id, clean);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      markBusy(null);
    }
  };

  const submitRemove = async () => {
    if (!confirming) return;
    markBusy("remove");
    setError(null);
    try {
      await onRemove(session.id);
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      markBusy(null);
    }
  };

  return (
    <>
      <DialogHeader className="text-left">
        <DialogTitle className="text-title font-medium">Manage run</DialogTitle>
        <DialogDescription className="text-sm leading-5 text-ink-2">
          Rename or remove this run in {project?.name || "its workspace"}.
        </DialogDescription>
      </DialogHeader>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submitRename();
        }}
      >
        <label htmlFor="run-manage-name" className="block text-sm font-medium text-ink">
          Run name
        </label>
        <Input
          id="run-manage-name"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          placeholder="Name this run"
          disabled={busy !== null}
          className="h-8 text-sm"
        />
        <div className="flex items-center justify-end gap-2">
          <Button variant="default" size="sm" type="submit" loading={busy === "rename"} disabled={!title.trim() || busy !== null}>
            Save name
          </Button>
        </div>
      </form>

      <div className="border-t border-hairline pt-3">
        <h3 className="text-sm font-medium text-ink">Remove run</h3>
        <p className="mt-0.5 text-xs leading-5 text-ink-3">
          Deletes this run's transcript and proof. Other runs and the workspace stay.
        </p>
        {confirming ? (
          <div className="mt-2.5 space-y-2 rounded-lg border border-hairline bg-track p-2.5">
            <p className="text-sm leading-5 text-ink">
              Remove <span className="font-medium">{session.title || "Untitled run"}</span>?
            </p>
            <p className="text-xs leading-5 text-ink-3">This cannot be undone.</p>
            <div className="flex items-center justify-end gap-2">
              <Button
                variant="outline"
                size="xs"
                autoFocus
                disabled={busy !== null}
                onClick={() => {
                  setConfirming(false);
                  setError(null);
                }}
                className="bg-surface text-ink"
              >
                Cancel
              </Button>
              <Button
                variant="destructive-outline"
                size="xs"
                loading={busy === "remove"}
                disabled={busy !== null}
                onClick={() => void submitRemove()}
              >
                Remove run
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="destructive-outline"
            size="sm"
            disabled={busy !== null}
            onClick={() => {
              setConfirming(true);
              setError(null);
            }}
            className="mt-2"
          >
            Remove run
          </Button>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-sm leading-5 text-destructive-foreground">
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={busy !== null} className="bg-track/50 text-ink">
          Close
        </Button>
      </div>
    </>
  );
}

export function RunManageDialog({
  open,
  onOpenChange,
  session,
  project,
  onRename,
  onRemove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: SessionRec | null;
  project: ProjectRec | null;
  onRename: (id: string, title: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return;
    onOpenChange(next);
  };
  return (
    <Dialog open={open && !!session} onOpenChange={handleOpenChange}>
      <DialogContent className={SHELL}>
        {session ? (
          <RunManageBody
            key={session.id}
            session={session}
            project={project}
            onRename={onRename}
            onRemove={onRemove}
            onClose={() => onOpenChange(false)}
            onBusyChange={setBusy}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Command palette ---------------- */

export type PaletteCommand = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
};

export function PaletteDialog({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: PaletteCommand[];
}) {
  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, PaletteCommand[]>();
    for (const c of commands) {
      if (!map.has(c.group)) {
        map.set(c.group, []);
        order.push(c.group);
      }
      map.get(c.group)!.push(c);
    }
    return order.map((g) => ({ group: g, items: map.get(g)! }));
  }, [commands]);

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search runs, workspaces, models, skills and actions" aria-label="Search commands" />
      <CommandList className="max-h-[380px] py-1">
        <CommandEmpty className="px-3 py-6 text-center text-sm text-ink-3">No command matches that search.</CommandEmpty>
        {groups.map((g) => (
          <CommandGroup
            key={g.group}
            heading={g.group}
            className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3"
          >
            {g.items.map((c) => (
              <CommandItem
                key={c.id}
                value={c.group + " " + c.label + " " + (c.hint || "") + " " + c.id}
                onSelect={() => {
                  onOpenChange(false);
                  c.run();
                }}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm text-ink-2 data-[selected=true]:bg-track data-[selected=true]:text-ink"
              >
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{c.label}</span>
                {c.hint ? <span className="max-w-[48%] shrink-0 truncate font-mono text-xs text-ink-3">{c.hint}</span> : null}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
      <div className="flex items-center gap-3 border-t border-hairline px-3 py-2 text-xs text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> browse
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>Enter</Kbd> run
        </span>
        <span className="ml-auto inline-flex items-center gap-1.5">
          <Kbd>Esc</Kbd> close
        </span>
      </div>
    </CommandDialog>
  );
}
