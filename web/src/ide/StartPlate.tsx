import { Button } from "@/components/ui/button";
import type { AppState, ProjectRec } from "@/lib/types";
import { maskHome, resolveHome } from "@/lib/format";
import { CrownMark } from "@/components/Marks";
import { FolderBrowser } from "./FolderBrowser";

type Props = {
  state: AppState;
  onPickFolder: (path: string) => Promise<void>;
  onOpenProject: (project: ProjectRec) => void;
};

export function StartPlate({ state, onPickFolder, onOpenProject }: Props) {
  const home = resolveHome(state);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto">
      <div className="relative mx-auto flex w-full max-w-[680px] flex-1 flex-col justify-center px-6 py-8">
        <div className="flex items-center gap-3">
          <CrownMark size={20} />
          <h1 className="text-[24px] font-medium leading-8 text-ink">Open a workspace</h1>
        </div>
        <p className="mt-2 max-w-[64ch] text-pretty text-sm leading-5 text-ink-2">
          Fleet reads the project first, asks before editing files, and leaves a proof with every run.
        </p>

        {state.fx.ready === false ? (
          <p role="alert" className="mt-4 rounded-lg border border-hairline bg-surface px-4 py-3 text-sm leading-5 text-ink">
            The <code className="font-mono text-[13px]">fx</code> agent engine was not found or is not executable on this machine, so
            runs cannot start yet. Install <code className="font-mono text-[13px]">fx</code>, then restart Fleet IDE.
          </p>
        ) : null}

        <p className="mt-3 text-xs leading-5 text-ink-2">
          Stolos checks that the <code className="font-mono text-[12px]">fx</code> binary exists and is executable; login belongs to <code className="font-mono text-[12px]">fx</code> itself. If you are not logged in, a run fails with the <code className="font-mono text-[12px]">fx</code> login error.
        </p>

        <section className="mt-6 rounded-xl border border-hairline bg-surface p-4" aria-label="Choose a workspace">
          <FolderBrowser onPick={onPickFolder} pickLabel="Open this workspace" />
        </section>

        {state.projects.length > 0 ? (
          <section className="mt-6" aria-label="Recent workspaces">
            <h2 className="pb-2 text-xs font-medium text-ink-3">Recent workspaces</h2>
            <ul className="space-y-1">
              {state.projects.map((p) => (
                <li key={p.id}>
                  <Button
                    variant="ghost"
                    onClick={() => onOpenProject(p)}
                    className="h-auto min-h-10 w-full justify-start gap-2 whitespace-normal rounded-md px-2 py-2 text-left text-sm font-normal"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{p.name}</span>
                      <span className="block truncate font-mono text-xs text-ink-3">{maskHome(p.path, home)}</span>
                    </span>
                    <span className="shrink-0 text-xs tabular-nums text-ink-3">
                      <span className="font-mono">{state.sessions.filter((s) => s.projectId === p.id).length}</span> runs
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <p className="mt-6 text-xs leading-5 tabular-nums text-ink-3">
          {state.method.steps.length} method steps, {state.skills.length} skills, {state.core.exists ? "Rattle gate" : "TypeScript mirror"}
        </p>
      </div>
    </div>
  );
}
