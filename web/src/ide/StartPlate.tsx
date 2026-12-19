import { Button } from "@/components/ui/button";
import type { AppState, ProjectRec } from "@/lib/types";
import { maskHome, resolveHome } from "@/lib/format";
import { CrownMark } from "./Marks";
import { FolderBrowser } from "./FolderBrowser";
import { KairosSignalField } from "./KairosVisuals";

type Props = {
  state: AppState;
  onPickFolder: (path: string) => Promise<void>;
  onOpenProject: (project: ProjectRec) => void;
};

export function StartPlate({ state, onPickFolder, onOpenProject }: Props) {
  const home = resolveHome(state);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
      <KairosSignalField className="pointer-events-none absolute right-[-40px] top-6 hidden w-[420px] opacity-80 lg:block" />
      <div className="relative mx-auto flex w-full max-w-[680px] flex-1 flex-col justify-center px-5 py-8 sm:px-6">
        <p className="kairos-label mb-2 flex items-center gap-2">
          <span className={"size-1.5 rounded-full " + (state.fx.ready === false ? "bg-unread kairos-signal-dot-pink" : "bg-dot-online kairos-signal-dot")} aria-hidden="true" />
          Stolos / Fleet engine
        </p>
        <div className="flex items-center gap-2.5">
          <CrownMark size={20} />
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">Open a workspace</h1>
        </div>
        <p className="mt-2 max-w-[58ch] text-sm leading-5 text-ink-2">
          Fleet reads the project first, asks before editing files, and leaves a proof with every run.
        </p>

        {state.fx.ready === false ? (
          <p role="alert" className="mt-4 rounded-lg border border-hairline bg-surface px-3 py-2 text-sm leading-5 text-ink">
            The <span className="font-mono">fx</span> agent engine was not found on this machine, so runs cannot start
            yet. Install fx, run <span className="font-mono">fx login codex</span>, then restart Fleet IDE.
          </p>
        ) : null}

        <section className="kairos-card mt-5 p-3" aria-label="Choose a workspace">
          <FolderBrowser onPick={onPickFolder} pickLabel="Open this workspace" />
        </section>

        {state.projects.length > 0 ? (
          <section className="mt-5" aria-label="Recent workspaces">
            <h2 className="kairos-label pb-1.5">Recent workspaces</h2>
            <ul className="space-y-0.5">
              {state.projects.map((p) => (
                <li key={p.id}>
                  <Button
                    variant="ghost"
                    onClick={() => onOpenProject(p)}
                    className="h-auto min-h-10 w-full justify-start gap-2 whitespace-normal rounded-md px-2 py-1.5 text-left text-sm font-normal"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{p.name}</span>
                      <span className="block truncate font-mono text-xs text-ink-3">{maskHome(p.path, home)}</span>
                    </span>
                    <span className="shrink-0 text-xs text-ink-3">
                      {state.sessions.filter((s) => s.projectId === p.id).length} runs
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <p className="kairos-label mt-5 leading-5">
          {state.method.steps.length} method steps / {state.skills.length} skills / gate {state.core.exists ? "Rattle core" : "TypeScript mirror"}
        </p>
      </div>
    </div>
  );
}
