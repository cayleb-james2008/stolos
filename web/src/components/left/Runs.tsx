// Left part: the crown, New run, his projects with their runs, Settings.
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { ChevronRight, Ellipsis, FolderPlus, Pencil, Plus, Search, Settings } from "lucide-react";
import { Crown } from "@/components/brand/Crown";
import { Fold } from "@/components/ui/Fold";
import { Menu, MENU_ITEM } from "@/components/ui/Menu";
import { Chase, Dot } from "@/components/ui/Mark";
import { useUi } from "@/app/ui";
import { useReorder } from "@/app/useReorder";
import { useRunList } from "@/app/useRunList";
import { useNow, useStored } from "@/lib/hooks";
import { runTitle, timeAgo } from "@/lib/format";
import { useDrafted } from "@/lib/drafts";
import { useFreeing } from "@/lib/freeing";
import { KEY } from "@/app/shortcuts";
import { byAttention, inPlace } from "@/lib/run-order";
import { cn } from "@/lib/utils";
import type { ProjectRec, SessionRec } from "@/lib/types";
import { LEFT_MS } from "../../../../opencode/gui/parse.ts";
import { STANDS } from "../../../../opencode/gui/words.ts";
import { EditDialog, type Edit } from "./EditDialog.tsx";

const WRONG: string[] = [STANDS.check, STANDS.failed];

/** Only what wants his eye gets a mark: one that finished has a dot until he opens it, one that is not done keeps a grey
 *  one for two days. */
function RunMark({ status, unseen, left, updatedAt }: Pick<SessionRec, "status" | "unseen" | "left" | "updatedAt">) {
  if (status === "running") return <Chase label="Working" />;
  if (status === "attention") return <Dot tone="warn" label="Needs you" />;
  if (status === "error") return <Dot tone="bad" label="Failed" />;
  if (left) return Date.now() - updatedAt < LEFT_MS ? <Dot tone={unseen && WRONG.includes(left) ? "bad" : "quiet"} label={"Not finished: " + left} /> : null;
  return unseen ? <Dot tone="good" label="Finished" /> : null;
}

/** In the place of the time, while it stands still for him or ended without being done. */
function inWords({ status, left, updatedAt }: Pick<SessionRec, "status" | "left" | "updatedAt">): [string, string] | null {
  if (status === "attention") return ["needs you", "text-warn"];
  if (status === "running") return null;
  const why = status === "error" ? STANDS.failed : left && Date.now() - updatedAt < LEFT_MS ? left : "";
  if (!why) return null;
  return why === STANDS.check ? ["check fails", "text-bad"] : why === STANDS.failed ? ["error", "text-bad"] : [why, "text-ink-2"];
}

/** What a folded group shows: the most urgent state inside it. It asks him, then works, then is over and not seen. */
function FoldedMark({ runs, openId }: { runs: SessionRec[]; openId: string | null }) {
  const over = runs.filter((r) => r.unseen && r.id !== openId);
  const most = runs.find((r) => r.status === "attention") ?? runs.find((r) => r.status === "running") ?? over.find((r) => r.status === "error") ?? over.find((r) => r.left) ?? over[0];
  return most ? <RunMark {...most} unseen /> : null;
}

/** True while the mouse is over the list: its rows keep their places. */
const Held = createContext(false);

/** So many runs of a project show at first; what works or waits always does. */
const FEW = 6;
const ICON = "size-4 shrink-0 text-icon";
const MORE = "grid h-8 w-8 shrink-0 place-items-center rounded-control text-icon hover:text-ink pointer-coarse:size-11 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100";

function RunRow({ run, open, unsent, now, onOpen, onEdit }: { run: SessionRec; open: boolean; unsent: boolean; now: number; onOpen: (id: string) => void; onEdit: (edit: Edit) => void }) {
  const { actions } = useUi();
  const title = runTitle(run.title);
  const free = useFreeing(run.id);
  const words = inWords(run);
  return (
    <li data-id={run.id} className={cn("row group relative gap-0", open && "bg-surface shadow-sheet hover:bg-surface")}>
      <button type="button" aria-current={open || undefined} onClick={() => onOpen(run.id)} className={cn("flex h-8 min-w-0 flex-1 items-center rounded-control pl-2 text-left pointer-coarse:h-11", free ? "pr-28 pointer-coarse:pr-38" : words ? "pr-22 pointer-coarse:pr-32" : "pr-10 pointer-coarse:pr-21")}>
        <span className="grid w-6 shrink-0 place-items-start"><RunMark {...run} unseen={run.unseen && !open} /></span>
        <span className={cn("min-w-0 flex-1 truncate", open ? "text-ink" : "text-ink-2", run.unseen && !open && "font-medium text-ink")}>{title}</span>
        {unsent && <Pencil role="img" aria-label="Not sent yet" className="ml-1.5 size-3.5 shrink-0 text-icon" />}
      </button>
      {free
        ? <span role="status" className="pointer-events-none absolute right-9 text-xs text-ink-2 pointer-coarse:right-12">{free === "busy" ? "Summing up…" : "Summed up"}</span>
        : <span aria-hidden="true" className={cn("pointer-events-none absolute right-2.5 text-xs tabular-nums group-focus-within:opacity-0 pointer-coarse:right-12 pointer-fine:group-hover:opacity-0", words?.[1] ?? "text-ink-3")}>{words?.[0] ?? timeAgo(run.updatedAt, now)}</span>}
      <span className="absolute right-0">
        <Menu below label={"Options for " + title} triggerClass={MORE} trigger={<Ellipsis className="size-4" aria-hidden="true" />}>
          {(close) => (
            <>
              <button type="button" className={MENU_ITEM} onClick={() => { close(); onEdit({ run, how: "rename" }); }}>Rename</button>
              <button type="button" className={MENU_ITEM} onClick={() => { close(); void actions.compact(run.id); }}>Sum up this chat</button>
              <button type="button" className={MENU_ITEM + " text-bad"} onClick={() => { close(); onEdit({ run, how: "delete" }); }}>Delete</button>
            </>
          )}
        </Menu>
      </span>
    </li>
  );
}

function RunList({ runs, openId, now, onOpen, onEdit }: { runs: SessionRec[]; openId: string | null; now: number; onOpen: (id: string) => void; onEdit: (edit: Edit) => void }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // The runs with words of his that have not gone out. The one he is in shows them in its box.
  const drafted = useDrafted().split(" ");
  const unsent = (r: SessionRec) => r.id !== openId && drafted.includes(r.id);
  const held = useContext(Held);
  const was = useRef({ order: [] as string[], shown: [] as string[] });
  const ordered = held ? inPlace(was.current.order, runs) : runs;
  const shown = all ? ordered : ordered.filter((r, i) => i < FEW || r.id === openId || r.status === "running" || r.status === "attention" || r.unseen || unsent(r) || (held && was.current.shown.includes(r.id)));
  was.current = { order: ordered.map((r) => r.id), shown: shown.map((r) => r.id) };
  useReorder(list, shown.map((r) => r.id));
  return (
    <ul ref={list} className="relative space-y-0.5">
      {shown.map((r) => <RunRow key={r.id} run={r} open={r.id === openId} unsent={unsent(r)} now={now} onOpen={onOpen} onEdit={onEdit} />)}
      {!runs.length && <li className="py-1.5 pl-8 text-meta text-ink-3">No runs yet</li>}
      {runs.length > shown.length || (all && runs.length > FEW) ? (
        <li>
          <button type="button" onClick={() => setAll(!all)} className="row h-8 pl-8 text-meta text-ink-3 hover:text-ink">{all ? "Show fewer" : "Show all " + runs.length}</button>
        </li>
      ) : null}
    </ul>
  );
}

function Project({ project, runs, openId, folded, now, onFold, onOpen, onNewRun, onEdit }: {
  project: ProjectRec;
  runs: SessionRec[];
  openId: string | null;
  folded: boolean;
  now: number;
  onFold: () => void;
  onOpen: (id: string) => void;
  onNewRun: (projectId: string) => void;
  onEdit: (edit: Edit) => void;
}) {
  return (
    <section aria-label={project.name}>
      <div className="row group gap-0">
        <button type="button" aria-expanded={!folded} onClick={onFold} className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-control pl-2 text-left text-meta font-medium pointer-coarse:h-11">
          <ChevronRight className={cn("size-4 shrink-0 text-icon transition-transform duration-(--press)", !folded && "rotate-90")} aria-hidden="true" />
          <span className="truncate">{project.name}</span>
          {folded && <FoldedMark runs={runs} openId={openId} />}
        </button>
        <Menu below label={"Options for " + project.name} triggerClass={MORE} trigger={<Ellipsis className="size-4" aria-hidden="true" />}>
          {(close) => (
            <>
              <button type="button" className={MENU_ITEM} onClick={() => { close(); onNewRun(project.id); }}>New run here</button>
              <button type="button" className={MENU_ITEM + " text-bad"} onClick={() => { close(); onEdit({ project, how: "remove" }); }}>Remove from Stolos</button>
            </>
          )}
        </Menu>
      </div>
      <Fold open={!folded}>{() => <RunList {...{ runs, openId, now, onOpen, onEdit }} />}</Fold>
    </section>
  );
}

/** Runs with no project of their own: one quiet group at the end of the projects. */
function NoProject({ runs, openId, folded, now, onFold, onOpen, onEdit }: {
  runs: SessionRec[];
  openId: string | null;
  folded: boolean;
  now: number;
  onFold: () => void;
  onOpen: (id: string) => void;
  onEdit: (edit: Edit) => void;
}) {
  return (
    <section aria-label="No project">
      <div className="row group gap-0">
        <button type="button" aria-expanded={!folded} onClick={onFold} className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-control pl-2 text-left text-meta font-medium pointer-coarse:h-11">
          <ChevronRight className={cn("size-4 shrink-0 text-icon transition-transform duration-(--press)", !folded && "rotate-90")} aria-hidden="true" />
          <span className="truncate">No project</span>
          {folded && <FoldedMark runs={runs} openId={openId} />}
        </button>
      </div>
      <Fold open={!folded}>{() => <RunList {...{ runs, openId, now, onOpen, onEdit }} />}</Fold>
    </section>
  );
}

export function Runs({ projects, sessions, openId, projectId, practising, onOpen, onNewRun, onAddProject, onSearch }: {
  projects: ProjectRec[];
  sessions: SessionRec[];
  openId: string | null;
  projectId: string | null;
  /** The request that is being practised while nothing else runs. */
  practising: string | null;
  onOpen: (id: string) => void;
  onNewRun: (projectId: string) => void;
  onAddProject: () => void;
  onSearch: () => void;
}) {
  const { openSettings } = useUi();
  const [folded, setFolded] = useStored<string[]>("stolos.closed-projects", []);
  const [edit, setEdit] = useState<Edit | null>(null);
  const now = useNow(true, 30_000);
  const unfiled = sessions.filter((s) => s.noProject).sort(byAttention);
  const NO_PROJECT = "no-project";
  const list = useRunList(openId);
  // Opening a run from elsewhere opens its group too.
  const open = sessions.find((s) => s.id === openId);
  const home = open ? (open.noProject ? NO_PROJECT : open.projectId) : null;
  const before = useRef(openId);
  useEffect(() => {
    if (before.current === openId || !home) return;
    before.current = openId;
    if (folded.includes(home)) setFolded(folded.filter((x) => x !== home));
  });

  return (
    <nav aria-label="Projects and runs" className="flex h-full min-h-0 flex-col pt-2">
      <div className="flex h-13 shrink-0 items-center gap-2.5 px-5">
        <Crown size={28} busy={sessions.some((s) => s.status === "running")} />
        <span className="text-[15px] font-medium">Stolos</span>
      </div>
      <div className="space-y-0.5 px-3 pb-4">
        <button type="button" disabled={!projectId} onClick={() => projectId && onNewRun(projectId)} title={"New run (" + KEY.newRun + ")"} className="row h-9 px-2 font-medium">
          <span className="-mx-0.5 grid size-5 shrink-0 place-items-center rounded-chip bg-ink-button text-ink-button-fg"><Plus className="size-3.5" aria-hidden="true" /></span>
          New run
        </button>
        <button type="button" onClick={onSearch} aria-keyshortcuts="Control+K" className="row h-9 px-2 text-ink-2">
          <Search className={ICON} aria-hidden="true" />
          <span className="flex-1">Search</span>
          <kbd className="kbd">Ctrl K</kbd>
        </button>
      </div>
      <div {...list.props} className="run-scroll min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-3">
        <Held.Provider value={list.over}>
        {projects.map((p) => (
          <Project
            key={p.id}
            project={p}
            runs={sessions.filter((s) => s.projectId === p.id).sort(byAttention)}
            openId={openId}
            folded={folded.includes(p.id)}
            now={now}
            onFold={() => setFolded(folded.includes(p.id) ? folded.filter((x) => x !== p.id) : [...folded, p.id])}
            onOpen={onOpen}
            onNewRun={onNewRun}
            onEdit={setEdit}
          />
        ))}
        {unfiled.length > 0 && (
          <NoProject
            runs={unfiled}
            openId={openId}
            folded={folded.includes(NO_PROJECT)}
            now={now}
            onFold={() => setFolded(folded.includes(NO_PROJECT) ? folded.filter((x) => x !== NO_PROJECT) : [...folded, NO_PROJECT])}
            onOpen={onOpen}
            onEdit={setEdit}
          />
        )}
        <button type="button" onClick={onAddProject} className="row h-8 px-2 text-meta text-ink-2">
          <FolderPlus className={ICON} aria-hidden="true" />
          Add a project
        </button>
        </Held.Provider>
      </div>
      <div className="shrink-0 px-3 pt-1 pb-3">
        {practising && (
          <p title={practising} className="flex h-8 items-center gap-2.5 px-2.5 text-meta text-ink-3">
            <Chase />
            <span className="min-w-0 truncate">Practising “{practising}”</span>
          </p>
        )}
        <button type="button" onClick={openSettings} className="row h-9 px-2 text-ink-2">
          <Settings className={ICON} aria-hidden="true" />
          Settings
        </button>
      </div>
      <EditDialog edit={edit} onClose={() => setEdit(null)} />
    </nav>
  );
}