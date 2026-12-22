// The run's title, how it stands while it is not simply over, and the way to the fleet.
import { Menu, PanelRight } from "lucide-react";
import { RankAvatar } from "@/components/avatar/RankAvatar";
import { Button } from "@/components/ui/Button";
import { Chase, Dot } from "@/components/ui/Mark";
import { useNow } from "@/lib/hooks";
import { helperList, pendingAsks, statusWord } from "@/lib/run-view";
import type { RunState } from "@/lib/run-state";
import { plural, ticking } from "@/lib/tool-text";

/** Said only while it matters: a finished run has its result in the chat. */
function Standing({ run, narrow }: { run: RunState; narrow: boolean }) {
  const status = statusWord(run);
  const now = useNow(run.running);
  if (status === "Needs you") return <p className="flex shrink-0 items-center gap-2 text-meta text-warn"><Dot tone="warn" label="Waiting" />Needs you</p>;
  if (status !== "Working") return null;
  return (
    <p className="flex shrink-0 items-center gap-2 text-meta text-ink-2">
      <Chase />
      <span className={narrow ? "sr-only" : undefined}>Working</span>
      <span className="nums text-ink-3">{ticking(now - run.turnStartedAt)}</span>
    </p>
  );
}

export function ChatHeader({ title, project, empty, run, narrow, panelShown, onMenu, onPanel }: {
  title: string;
  project: string;
  /** Nothing asked yet: the question in the middle says all there is to say. */
  empty: boolean;
  run: RunState;
  narrow: boolean;
  panelShown: boolean;
  onMenu: () => void;
  onPanel: () => void;
}) {
  const asks = pendingAsks(run).length;
  const crew = helperList(run).slice(-4);
  return (
    <header className="flex h-13 shrink-0 items-center gap-3 pr-3 pl-3 sm:pl-5">
      {narrow && (
        <Button variant="ghost" size="icon" aria-label="Projects and runs" onClick={onMenu}>
          <Menu className="size-4" aria-hidden="true" />
        </Button>
      )}
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <h1 className={empty ? "sr-only" : "truncate text-[15px] font-medium"}>{title}</h1>
        {project && !narrow && !empty && <span className="shrink-0 text-meta text-ink-3">{project}</span>}
      </div>
      <Standing run={run} narrow={narrow} />
      <Button variant="ghost" size="sm" aria-label={panelShown ? "Hide the side panel" : "Show the side panel" + (asks ? ", " + asks + " waiting for you" : "")} aria-expanded={panelShown} onClick={onPanel} className="px-2">
        {crew.length > 0 && !panelShown && !narrow && (
          <span className="flex -space-x-1.5" title={plural(helperList(run).length, "helper")}>
            {crew.map((h) => <RankAvatar key={h.id} name={h.name} role={h.role} />)}
          </span>
        )}
        <span className="relative">
          <PanelRight className="size-4" aria-hidden="true" />
          {!panelShown && asks > 0 && <span className="absolute -top-1 -right-1 size-2 rounded-[2px] bg-dot-amber ring-2 ring-surface" />}
        </span>
      </Button>
    </header>
  );
}