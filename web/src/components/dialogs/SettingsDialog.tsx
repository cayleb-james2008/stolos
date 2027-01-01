// Only what he can really change: the look, the models, connected tools, learning, and the memory folder.
import { useRef, useState, type FormEvent } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogHead } from "@/components/ui/Dialog";
import { ResizeHandle } from "@/components/ui/ResizeHandle";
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
const SIZE = { name: "settings", label: "Resize Settings", min: 520, max: 1200 };
const PARTS = [["look", "Look"], ["telling", "Notifications"], ["models", "Models"], ["tools", "Connected tools"], ["learning", "Learning"], ["memory", "Memory folder"]] as const;
type Part = (typeof PARTS)[number][0];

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

function Telling({ on, onSaved }: { on: boolean; onSaved: () => Promise<void> }) {
  const [problem, setProblem] = useState("");
  const flip = () => api("/api/settings", { notify: !on }).then(() => (setProblem(""), onSaved())).catch((e) => setProblem(errText(e)));
  return (
    <div className="space-y-2">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" role="switch" className="switch mt-0.5" checked={on} onChange={() => void flip()} aria-describedby="telling-what" />
        <span className="min-w-0">
          Tell me when a run finishes or asks
          <span id="telling-what" className="mt-0.5 block text-meta text-ink-2">A desktop notification with the run's title, only while no Stolos window is in front: for a question, or for work that took more than ten seconds.</span>
        </span>
      </label>
      {problem && <p role="alert" className="break-words text-bad">{problem}</p>}
    </div>
  );
}

export function SettingsDialog({ open, onClose, theme, onTheme, connections, notify, practice, today, evolution, vaultPath, home, onSaved }: {
  open: boolean;
  onClose: () => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  connections: Connections;
  notify: boolean;
  practice: boolean;
  today?: Learned["today"];
  evolution?: Learned["evolution"];
  vaultPath: string;
  home?: string;
  onSaved: () => Promise<void>;
}) {
  const [at, setAt] = useState<Part>("look");
  const page = useRef<HTMLDivElement>(null);
  /** He chose a part from the list: the scroll that brings it up does not choose another. */
  const jumped = useRef(false);
  const go = (part: Part) => {
    jumped.current = true;
    setAt(part);
    page.current?.querySelector('[data-part="' + part + '"]')?.scrollIntoView({ block: "start" });
  };
  const follow = () => {
    const view = page.current!;
    if (jumped.current) return;
    const passed = [...view.querySelectorAll<HTMLElement>("[data-part]")].filter((el) => el.offsetTop <= view.scrollTop + 40);
    setAt((passed.at(-1)?.dataset.part as Part | undefined) ?? "look");
  };
  const own = () => void (jumped.current = false);

  return (
    <Dialog open={open} onClose={onClose} label="Settings" width={720} resize={SIZE} plain>
      <DialogHead title="Settings" onClose={onClose} />
      <div className="relative flex min-h-0 flex-1">
        <div className="column-settings">
          <nav aria-label="Parts of Settings" className="space-y-0.5 overflow-y-auto px-2">
            {PARTS.map(([id, label]) => (
              <button key={id} type="button" aria-current={at === id || undefined} onClick={() => go(id)} className={cn("row h-8 px-3 text-sm transition-colors duration-(--press)", at === id ? "bg-track font-medium text-ink" : "text-ink-2")}>
                <span className="truncate">{label}</span>
              </button>
            ))}
          </nav>
          <ResizeHandle name="settings-list" label="Resize the Settings list" edge="right" min={130} max={300} />
        </div>
        <div ref={page} onScroll={follow} onWheel={own} onPointerDown={own} onKeyDown={own} className="relative min-h-0 min-w-0 flex-1 space-y-7 overflow-y-auto px-5 pb-8">
          <section data-part="look" className="space-y-3">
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
          <section data-part="telling" className="space-y-3">
            <h3 className="font-medium">Notifications</h3>
            <Telling on={notify} onSaved={onSaved} />
          </section>
          <section data-part="models" className="space-y-3">
            <h3 className="font-medium">Models</h3>
            <ModelSettings connections={connections} />
          </section>
          <section data-part="tools" className="space-y-3">
            <h3 className="font-medium">Connected tools</h3>
            <ConnectedTools />
          </section>
          <section data-part="learning" className="space-y-3">
            <h3 className="font-medium">Learning</h3>
            <Learning on={practice} today={today} evolution={evolution} onSaved={onSaved} />
          </section>
          {/* As tall as the view, so that the last parts too can be brought to the top. */}
          <section data-part="memory" className="min-h-full space-y-3">
            <h3 className="font-medium">Memory folder</h3>
            <Vault path={maskHome(vaultPath, home)} onSaved={onSaved} />
          </section>
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-6 rounded-b-dialog bg-gradient-to-t from-surface to-transparent" />
      </div>
    </Dialog>
  );
}
