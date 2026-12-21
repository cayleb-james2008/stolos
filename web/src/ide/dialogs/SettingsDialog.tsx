import { useEffect, useMemo, useState } from "react";
import { Check, Search, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";
import { maskHome, resolveHome } from "@/lib/format";
import type { AppState, ConfigOption, SessionRec } from "@/lib/types";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { SHELL, errorText, type ThemeMode } from "./shared";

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
  onSetVaultPath,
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
  onSetVaultPath: (vaultPath: string) => Promise<void>;
  onRetro: () => void;
  onInsertSkill: (name: string) => void;
}) {
  const [q, setQ] = useState("");
  const [vaultPath, setVaultPath] = useState("");
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const home = resolveHome(state);
  const effectiveVaultPath = maskHome(state.settings.vaultPath, home) || state.settings.vaultPath;
  const defaultVaultPath = maskHome(state.settings.defaultVaultPath, home) || "~/Work/vault";
  useEffect(() => {
    if (!open) {
      setQ("");
      return;
    }
    setVaultPath(effectiveVaultPath);
    setVaultError(null);
  }, [open, effectiveVaultPath]);

  const saveVaultPath = async () => {
    setVaultBusy(true);
    setVaultError(null);
    try {
      await onSetVaultPath(vaultPath.trim());
    } catch (e) {
      setVaultError(errorText(e));
    } finally {
      setVaultBusy(false);
    }
  };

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
    { v: "light", label: "Day Press" },
    { v: "dark", label: "Night Press" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[580px] gap-4 rounded-xl border border-hairline bg-surface p-6 text-ink shadow-lift sm:rounded-xl">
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
                System is the default and follows your desktop scheme. Day Press is the light theme; Night Press is the dark one.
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
              This app is local-first. The daemon listens on {state.server.host}:{state.server.port}, decisions stay on this machine, and state lives in ~/.local/share/fleet-ide. The gate marks a run verified only when a real check (a test, build, lint, typecheck or script) passed after its last edit.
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
                Ask asks before edits and one-way steps. Auto runs edits, checks and snapshot-backed shell writes on its own, and asks only before one-way steps. Full access never stops to ask; it records each step's tier in the receipt and keeps undo where it can snapshot.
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
            <div>
              <h3 className="text-sm font-medium text-ink">Vault memory path</h3>
              <p className="mt-0.5 text-xs leading-5 text-ink-3">
                Fleet Method reads decisions.md and lessons.md from this folder. Default: {defaultVaultPath}. The saved vaultPath setting overrides FLEET_IDE_VAULT, which overrides the default.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <Input
                  value={vaultPath}
                  onChange={(e) => setVaultPath(e.target.value)}
                  aria-label="Vault path"
                  className="h-8 font-mono text-sm"
                />
                <Button
                  size="sm"
                  variant="outline"
                  aria-label="Apply vault path"
                  onClick={() => void saveVaultPath()}
                  disabled={!vaultPath.trim() || vaultBusy}
                  className="bg-track/50 text-ink"
                >
                  Apply
                </Button>
              </div>
              {vaultError ? (
                <p role="alert" className="mt-2 text-xs leading-5 text-destructive-foreground">
                  {vaultError}
                </p>
              ) : null}
            </div>
            <ol className="space-y-3">
              {state.method.steps.map((s, i) => (
                <li key={s.id} className="flex gap-3">
                  <span className="mt-0.5 w-4 shrink-0 font-mono text-xs tabular-nums text-ink-3">{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-ink">{s.label}</span>
                    <span className="block text-xs leading-5 text-ink-3">{s.hint}</span>
                  </span>
                </li>
              ))}
            </ol>
            <div className="rounded-lg border border-hairline bg-track p-3">
              <p className="text-xs leading-5 text-ink-2">
                These steps are written into every session prompt. Lessons captured at run end wait in the lesson inbox until you accept or reject them.
              </p>
              <Button variant="outline" size="sm" onClick={onRetro} className="mt-2 bg-track/50 text-ink">
                <Undo2 className="size-3.5" aria-hidden="true" />
                Open lesson inbox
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
            <ul className="max-h-64 space-y-1 overflow-y-auto pr-1">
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
