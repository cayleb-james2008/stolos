// The run's title, how it stands while working, and the way to the side.
import { Menu as MenuIcon } from "lucide-react";
import { RankAvatar } from "@/components/avatar/RankAvatar";
import { SideButton } from "@/components/side/SideButton";
import { Button } from "@/components/ui/Button";
import { Chase, Dot } from "@/components/ui/Mark";
import { KEY } from "@/app/shortcuts";
import { useNow } from "@/lib/hooks";
import { helperList, pendingAsks, statusWord, workedFor } from "@/lib/run-view";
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
      <span className="nums text-ink-3">{ticking(workedFor(run, now))}</span>
    </p>
  );
}

export function ChatHeader({ title, project, empty, run, narrow, runsAway, sideShown, onMenu, onSide }: {
  title: string;
  project: string;
  /** Nothing asked yet: the question in the middle says all there is to say. */
  empty: boolean;
  run: RunState;
  narrow: boolean;
  /** The run list is not beside the chat, so there is a button for it here. */
  runsAway: boolean;
  /** The side stands beside the chat, and the button for it stands in the side. */
  sideShown: boolean;
  onMenu: () => void;
  onSide: () => void;
}) {
  const crew = helperList(run).slice(-4);
  return (
    <header className="flex h-13 shrink-0 items-center gap-2 pr-3 pl-3 sm:gap-3 sm:pl-5">
      {runsAway && (
        <Button variant="ghost" size="icon" aria-label="Projects and runs" title={"Run list (" + KEY.runList + ")"} onClick={onMenu}>
          <MenuIcon className="size-4" aria-hidden="true" />
        </Button>
      )}
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <h1 className={empty ? "sr-only" : "min-w-0 truncate text-[15px] font-medium"}>{title}</h1>
        {/* When the columns are wide the project's name gives way long before the title does. */}
        {project && !narrow && !empty && <span className="min-w-0 shrink-[99] truncate text-meta text-ink-3">{project}</span>}
      </div>
      <Standing run={run} narrow={narrow} />
      {!sideShown && (
        <SideButton open={false} asks={pendingAsks(run).length} onClick={onSide}>
          {crew.length > 0 && !narrow && (
            <span className="flex -space-x-1.5" title={plural(helperList(run).length, "helper")}>
              {crew.map((h) => <RankAvatar key={h.id} name={h.name} role={h.role} />)}
            </span>
          )}
        </SideButton>
      )}
    </header>
  );
}