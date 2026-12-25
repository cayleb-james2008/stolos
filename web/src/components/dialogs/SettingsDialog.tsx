// Only what he can really change: the look, the models, the memory folder.
import { useState, type FormEvent } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogHead } from "@/components/ui/Dialog";
import { api, errText } from "@/lib/api";
import { maskHome } from "@/lib/format";
import { cn } from "@/lib/utils";
import { THEMES, type Theme } from "@/app/useTheme";
import type { Connections } from "@/app/useConnections";
import type { Learned } from "@/lib/types";
import { ConnectedTools } from "./ConnectedTools.tsx";
import { Learning } from "./Learning.tsx";
import { ModelSettings } from "./ModelSettings.tsx";

const LOOKS: Record<Theme, typeof Sun> = { system: Monitor, light: Sun, dark: Moon };

function Vault({ path, onSaved }: { path: string; onSaved: () => Promise<void> }) {
  const [value, setValue] = useState(path);
  const [problem, setProblem] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api("/api/settings", { vaultPath: value.trim() });
      setProblem("");
      await onSaved();
    } catch (err) {
      setProblem(errText(err));
    }
  };
  return (
    <form onSubmit={save} className="space-y-1.5">
      <div className="flex gap-2">
        <input className="field font-mono" value={value} onChange={(e) => setValue(e.target.value)} aria-label="Memory folder" />
        <Button size="md" type="submit" disabled={!value.trim() || value === path}>Save</Button>
      </div>
      {problem && <p role="alert" className="break-words text-bad">{problem}</p>}
    </form>
  );
}

export function SettingsDialog({ open, onClose, theme, onTheme, connections, practice, today, vaultPath, home, onSaved }: {
  open: boolean;
  onClose: () => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  connections: Connections;
  practice: boolean;
  today?: Learned["today"];
  vaultPath: string;
  home?: string;
  onSaved: () => Promise<void>;
}) {
  const hasFree = connections.connections.some((c) => c.state === "ready" && c.models.some((m) => m.free));
  return (
    <Dialog open={open} onClose={onClose} label="Settings" width={520}>
      <DialogHead title="Settings" onClose={onClose} />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 pb-8">
          <section className="space-y-3">
            <h3 className="font-medium">Look</h3>
            <div role="radiogroup" aria-label="Look" className="pills relative grid w-full grid-cols-3 rounded-control bg-track p-0.5">
              <span aria-hidden="true" className="pill" style={{ translate: THEMES.findIndex(([id]) => id === theme) * 100 + "%" }} />
              {THEMES.map(([id, label]) => {
                const Icon = LOOKS[id];
                return (
                  <label key={id} className={cn("relative flex h-8 cursor-pointer items-center justify-center gap-2 rounded-chip font-medium transition-colors duration-(--press) has-focus-visible:outline-2 has-focus-visible:outline-accent pointer-coarse:h-11", theme !== id && "text-ink-2 hover:text-ink")}>
                    <input type="radio" name="look" className="sr-only" checked={theme === id} onChange={() => onTheme(id)} />
                    <Icon className="size-4 text-icon" aria-hidden="true" />
                    {label}
                  </label>
                );
              })}
            </div>
          </section>
          <section className="space-y-3">
            <h3 className="font-medium">Models</h3>
            <ModelSettings connections={connections} />
          </section>
          <section className="space-y-3">
            <h3 className="font-medium">Connected tools</h3>
            <ConnectedTools />
          </section>
          <section className="space-y-3">
            <h3 className="font-medium">Learning</h3>
            <Learning on={practice} hasFree={hasFree} today={today} onSaved={onSaved} />
          </section>
          <section className="space-y-3">
            <h3 className="font-medium">Memory folder</h3>
            <Vault path={maskHome(vaultPath, home)} onSaved={onSaved} />
          </section>
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-6 rounded-b-dialog bg-gradient-to-t from-surface to-transparent" />
      </div>
    </Dialog>
  );
}
