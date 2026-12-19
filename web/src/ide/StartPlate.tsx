import { Button } from "@/components/ui/button";
import { Pill } from "@/components/kibo-ui/pill";
import type { AppState, ProjectRec } from "@/lib/types";
import { maskHome } from "@/lib/format";
import { ArchPlate, CrownMark } from "./Marks";
import { FolderBrowser } from "./FolderBrowser";

type Props = {
  state: AppState;
  onPickFolder: (path: string) => Promise<void>;
  onOpenProject: (project: ProjectRec) => void;
};

export function StartPlate({ state, onPickFolder, onOpenProject }: Props) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[860px] px-4 py-6 sm:px-8">
        <div className="flex items-start gap-3">
          <CrownMark size={26} className="mt-1" />
          <div className="min-w-0">
            <h1 className="text-[26px] font-medium leading-8 tracking-[-0.02em] text-ink">Point Fleet at a folder.</h1>
            <p className="mt-1 max-w-[58ch] text-sm leading-5 text-ink-2">
              Fleet works inside a workspace. It reads first, argues the plan, asks before touching files, and leaves a proof behind with every run.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-[minmax(0,1fr)_292px]">
          <section aria-label="Choose a folder">
            <h2 className="pb-2 text-sm font-medium text-ink">Choose a workspace</h2>
            <FolderBrowser onPick={onPickFolder} pickLabel="Open this workspace" />

            {state.projects.length > 0 ? (
              <div className="mt-5">
                <h2 className="pb-2 text-sm font-medium text-ink">Or open a workspace again</h2>
                <ul className="space-y-1 rounded-xl border border-hairline bg-surface p-1.5">
                  {state.projects.map((p) => (
                    <li key={p.id}>
                      <Button
                        variant="ghost"
                        onClick={() => onOpenProject(p)}
                        className="h-auto min-h-10 w-full justify-start gap-2 whitespace-normal px-2 py-1.5 text-left text-sm font-normal"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-ink">{p.name}</span>
                          <span className="block truncate font-mono text-xs text-ink-3">{maskHome(p.path)}</span>
                        </span>
                        <span className="shrink-0 text-xs text-ink-3">
                          {state.sessions.filter((s) => s.projectId === p.id).length} runs
                        </span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          <aside aria-label="How Fleet works here" className="space-y-4">
            <div className="rounded-2xl border border-hairline bg-board p-3">
              <ArchPlate className="h-auto w-full text-ink-3" />
              <div className="mt-2 flex flex-wrap items-center gap-2 px-1">
                <Pill variant="secondary" className="min-h-6 bg-surface py-0.5 text-xs">
                  {state.method.steps.length} method steps
                </Pill>
                <Pill variant="secondary" className="min-h-6 bg-surface py-0.5 text-xs">
                  {state.skills.length} skills
                </Pill>
                <Pill variant={state.core.exists ? "success" : "secondary"} className="min-h-6 bg-surface py-0.5 text-xs">
                  {state.core.exists ? "Rattle gate" : "Gate mirror"}
                </Pill>
              </div>
            </div>

            <div>
              <h2 className="pb-2 text-sm font-medium text-ink">The Fleet method, always on</h2>
              <ol className="space-y-2">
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
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
