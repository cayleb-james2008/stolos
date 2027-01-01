// A run with nothing in it: one question over the message box, and under it at most three real ways to begin.
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ArrowRight, Check, ChevronDown, CircleX, CornerUpLeft, FolderPlus, ListTodo, type LucideIcon } from "lucide-react";
import { Crown } from "@/components/brand/Crown";
import { MENU_ITEM } from "@/components/ui/Menu";
import { api, sessionUrl } from "@/lib/api";
import { shortTick } from "../../../../opencode/gui/side.ts";
import { runTitle, timeAgo, withoutMarks } from "@/lib/format";
import { usePresence } from "@/lib/motion";
import { reduceEvents } from "@/lib/run-state";
import { lastResult, turnChecks } from "@/lib/run-view";
import type { FleetEvent, ProjectRec, SessionRec } from "@/lib/types";

type Starter = { icon: LucideIcon; label: string; what: string; note?: string; text?: string; openId?: string };

function startersFrom(prev: SessionRec | null, events: FleetEvent[], next: string[]): Starter[] {
  const out: Starter[] = [];
  if (prev) {
    const run = reduceEvents(events);
    const result = lastResult(run) ?? Object.values(run.results).at(-1);
    const check = result && (result.word === "FAILED" || result.word === "CHECK_FAILED") ? turnChecks(run, result.turnId).after : null;
    if (check) out.push({ icon: CircleX, label: "Fix the failing check", what: check.command, text: "The check `" + check.command + "` is failing. Find out why and fix it." });
    const left = run.plan.filter((p) => p.state !== "done");
    if (left.length) out.push({ icon: ListTodo, label: "Finish the plan", what: shortTick(left[0]!.text), text: "Finish what was left of the last plan:\n" + left.map((p) => "- " + p.text).join("\n") });
  }
  for (const text of next.slice(0, 2)) out.push({ icon: ArrowRight, label: "Next", what: withoutMarks(text), text });
  if (prev) out.push({ icon: CornerUpLeft, label: "Go back to", what: runTitle(prev.title), note: timeAgo(prev.updatedAt), openId: prev.id });
  return out.slice(0, 3);
}

function FolderHeading({ project, projects, picked, onPick, onAdd }: {
  project: string;
  projects: ProjectRec[];
  picked: string | null;
  onPick: (project: ProjectRec) => void;
  onAdd?: () => void;
}) {
  const id = "folder-" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const how = usePresence(open);
  const kept = useRef<ReactNode>(null);
  const close = () => ref.current?.hidePopover();
  if (open) {
    kept.current = (
      <>
        {projects.map((p) => (
          <button key={p.id} type="button" aria-pressed={picked === p.path} onClick={() => { close(); onPick(p); }} className={MENU_ITEM}>
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            {picked === p.path && <Check className="size-4 shrink-0 text-accent" aria-hidden="true" />}
          </button>
        ))}
        {onAdd && (
          <button type="button" onClick={() => { close(); onAdd(); }} className={MENU_ITEM + " border-t border-hairline text-ink-2"}>
            <FolderPlus className="size-4 shrink-0 text-icon" aria-hidden="true" />
            <span className="flex-1 text-left">Add a folder…</span>
          </button>
        )}
      </>
    );
  }
  return (
    <>
      <h2 className="text-title font-medium">
        What should we do in{" "}
        <span className="inline-flex max-w-full items-baseline whitespace-nowrap">
          <button
            type="button"
            id={id + "-trigger"}
            popoverTarget={id}
            aria-haspopup="true"
            className="inline-flex min-w-0 max-w-full items-center gap-0.5 rounded-control py-0.5 pr-0.5 pl-1 align-baseline text-ink-2 transition-colors duration-(--press) hover:bg-track hover:text-ink aria-expanded:bg-track pointer-coarse:min-h-11"
            style={{ anchorName: "--" + id } as CSSProperties}
          >
            <span className="truncate">{project}</span>
            <ChevronDown className="size-4 shrink-0 text-icon" aria-hidden="true" />
          </button>?
        </span>
      </h2>
      <div
        ref={ref}
        id={id}
        popover="auto"
        role="group"
        aria-label="Folder"
        className="menu"
        style={{ positionAnchor: "--" + id } as CSSProperties}
        onBeforeToggle={(e) => { const next = e.newState === "open"; flushSync(() => setOpen(next)); }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          const items = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled])")];
          const at = items.indexOf(document.activeElement as HTMLElement);
          items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
        }}
        onToggle={(e) => {
          if (e.newState !== "open") return;
          ref.current?.querySelector<HTMLElement>('[aria-pressed="true"], button')?.focus({ preventScroll: true });
        }}
      >
        {how && kept.current}
      </div>
    </>
  );
}

export function Hello({ project, projects = [], picked = null, onPick, onAdd }: {
  project: string;
  projects?: ProjectRec[];
  picked?: string | null;
  onPick?: (project: ProjectRec) => void;
  onAdd?: () => void;
}) {
  return (
    <div data-start className="flex flex-col items-center gap-5 px-5 pb-7 text-center">
      <Crown size={56} />
      {onPick && project
        ? <FolderHeading project={project} projects={projects} picked={picked} onPick={onPick} onAdd={onAdd} />
        : <h2 className="text-title font-medium">What should we do{project ? " in " + project : ""}?</h2>}
    </div>
  );
}

export function StartHello({ target, current, projects, onPick, onAdd }: {
  target: { name: string; path: string } | null;
  current: ProjectRec | null;
  projects: ProjectRec[];
  onPick: (project: ProjectRec) => void;
  onAdd: () => void;
}) {
  return (
    <Hello
      project={target?.name ?? current?.name ?? ""}
      projects={projects}
      picked={target?.path ?? current?.path ?? null}
      onPick={onPick}
      onAdd={onAdd}
    />
  );
}

export function Starters({ previous, projectId, onWrite, onOpen }: { previous: SessionRec | null; projectId: string | null; onWrite: (text: string) => void; onOpen: (id: string) => void }) {
  const [starters, setStarters] = useState<Starter[]>([]);
  useEffect(() => {
    setStarters([]);
    if (!previous && !projectId) return;
    let gone = false;
    const past = previous
      ? api<{ events: FleetEvent[]; metaEvents?: FleetEvent[] }>(sessionUrl(previous.id))
          .then((page) => [...(page.metaEvents ?? []), ...page.events].sort((a, b) => a.seq - b.seq))
          .catch(() => [])
      : Promise.resolve<FleetEvent[]>([]);
    const next = projectId
      ? api<{ points?: unknown }>("/api/projects/" + encodeURIComponent(projectId) + "/next")
          .then((r) => (Array.isArray(r.points) ? r.points.filter((p): p is string => typeof p === "string" && Boolean(p.trim())) : []))
          .catch(() => [])
      : Promise.resolve<string[]>([]);
    Promise.all([past, next]).then(([events, points]) => {
      if (!gone) setStarters(startersFrom(previous, events, points));
    });
    return () => {
      gone = true;
    };
  }, [previous?.id, projectId]);

  return (
    <ul data-start aria-label="Ways to begin" className="mx-auto w-full max-w-190 px-5 pt-4">
      {starters.map(({ icon: Icon, label, what, note, text, openId }) => (
        <li key={label + ":" + what}>
          <button type="button" onClick={() => (openId ? onOpen(openId) : onWrite(text!))} className="row min-h-10 px-3">
            <Icon className="size-4 shrink-0 text-icon" aria-hidden="true" />
            <span className="shrink-0">{label}</span>
            <span className="min-w-0 flex-1 truncate text-ink-3">{what}</span>
            {note && <span className="shrink-0 text-xs text-ink-3 tabular-nums">{note}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
