// Three parts: projects and runs, the chat with the main agent on a sheet of its own, the fleet beside it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FolderPlus, Moon, PanelRight, Plus, Settings, Sun, X } from "lucide-react";
import { useAppState } from "@/app/useAppState";
import { useRun } from "@/app/useRun";
import { useActions } from "@/app/useActions";
import { useConnections } from "@/app/useConnections";
import { useGlide } from "@/app/useGlide";
import { useTheme } from "@/app/useTheme";
import { UiContext } from "@/app/ui";
import { byAttention, Runs } from "@/components/left/Runs";
import { PieceContext } from "@/components/pieces/context";
import { Chat } from "@/components/chat/Chat";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { Composer, type Draft } from "@/components/chat/Composer";
import { Hello, Starters } from "@/components/chat/Start";
import { MODEL_MENU } from "@/components/chat/Pickers";
import { Panel, tabFor, type Tab } from "@/components/side/Panel";
import { DiffDialog, type DiffTarget } from "@/components/dialogs/DiffDialog";
import { FolderDialog } from "@/components/dialogs/FolderDialog";
import { SettingsDialog } from "@/components/dialogs/SettingsDialog";
import { Palette, type Command } from "@/components/Palette";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useMediaQuery, useStored } from "@/lib/hooks";
import { runTitle } from "@/lib/format";
import { pendingAsks } from "@/lib/run-view";
import { cn } from "@/lib/utils";

const NO_DRAFT: Draft = { text: "", images: [] };
const messageBox = () => document.querySelector<HTMLTextAreaElement>("textarea[aria-label=Message]");

export default function App() {
  const app = useAppState();
  const [error, setError] = useState("");
  const onError = useCallback((text: string) => setError(text), []);
  const { openId, run, files, hasEarlier, loading, open, loadEarlier, setConfig } = useRun(app.listener, app.putSession, onError);
  const running = useRef(false);
  running.current = run.running;
  const actions = useActions({ openId, running, open, putSession: app.putSession, setState: app.setState, refresh: app.refresh, setConfig, onError });
  const connections = useConnections();
  const { theme, setTheme } = useTheme();

  const phone = useMediaQuery("(max-width: 759px)");
  const narrow = useMediaQuery("(max-width: 1099px)");
  // The panel comes by itself when a run has a plan or a crew. Opened by hand it stays for every run, until he closes it.
  const [keepPanel, setKeepPanel] = useStored("stolos.panel-kept", false);
  const [panelHere, setPanelHere] = useState<boolean | null>(null);
  const [lastOpen, setLastOpen] = useStored<string | null>("stolos.run", null);
  const [sheet, setSheet] = useState<"runs" | "panel" | null>(null);
  // Null until he picks one: the panel then shows what the run is about.
  const [tab, setTab] = useState<Tab | null>(null);
  const [helper, setHelper] = useState<string | null>(null);
  const [diff, setDiff] = useState<DiffTarget | null>(null);
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const [searching, setSearching] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const state = app.state;
  const session = state?.sessions.find((s) => s.id === openId) ?? null;
  const [fallbackProject, setFallbackProject] = useState<string | null>(null);
  const projectId = session?.projectId ?? fallbackProject ?? state?.projects[0]?.id ?? null;
  const project = state?.projects.find((p) => p.id === projectId) ?? null;

  const openRun = useCallback((id: string) => {
    setSheet(null);
    setError("");
    setTab(null);
    setHelper(null);
    setDiff(null);
    setPanelHere(null);
    void open(id);
  }, [open]);

  // Open the run he had open last, else the newest one.
  const booted = useRef(false);
  useEffect(() => {
    if (!state || booted.current) return;
    booted.current = true;
    const first = state.sessions.find((s) => s.id === lastOpen) ?? [...state.sessions].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (first) openRun(first.id);
  }, [state]);

  useEffect(() => {
    if (!session) return;
    setLastOpen(session.id);
    setFallbackProject(session.projectId);
  }, [session?.id]);

  // The run that was open is gone (deleted, or its project removed).
  useEffect(() => {
    if (state && openId && !loading && !state.sessions.some((s) => s.id === openId)) void open(null);
  }, [state?.sessions, openId, loading]);

  const title = session ? runTitle(run.title || session.title) : "Stolos";
  const asks = pendingAsks(run).length;
  const empty = !run.items.length && !run.running && !asks && !loading;
  useEffect(() => {
    document.title = (asks ? "Needs you · " : "") + (session ? title + " · " : "") + "Stolos";
  }, [asks, title, session?.id]);

  const showPanel = useCallback(() => {
    if (narrow) setSheet("panel");
    else setPanelHere(true);
  }, [narrow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      setSheet(null);
      setSearching((on) => !on);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const write = useCallback((text: string) => {
    setSheet(null);
    if (openId) setDrafts((d) => ({ ...d, [openId]: { text, images: d[openId]?.images ?? [] } }));
    requestAnimationFrame(() => {
      const box = messageBox();
      box?.focus();
      box?.setSelectionRange(text.length, text.length);
    });
  }, [openId]);

  const ui = useMemo(() => ({
    actions,
    write,
    showDiff: (turn: string, path?: string) => setDiff({ turn, path }),
    showHelper: (id: string) => {
      setHelper(id);
      setTab("fleet");
      showPanel();
    },
    openSettings: () => {
      setSheet(null);
      void connections.load();
      setSettings(true);
    },
    openModels: () => document.getElementById(MODEL_MENU)?.showPopover(),
    showAsk: (id: string) => {
      setSheet(null);
      // After the sheet, if any, is out of the way.
      requestAnimationFrame(() => {
        const card = document.querySelector('[data-ask="' + CSS.escape(id) + '"]');
        card?.scrollIntoView({ block: "center" });
        card?.querySelector("button")?.focus({ preventScroll: true });
      });
    },
  }), [actions, write, showPanel, connections.load]);

  const dock = useGlide<HTMLDivElement>(empty, openId);
  // Pictures and pages in a reply come from this project; only a row of the chat may send.
  const root = project?.path ?? null;
  const { openLocal } = actions;
  const pieces = useMemo(() => ({ send: null, answered: null, base: files, root, openLocal }), [files, root, openLocal]);

  if (!state) {
    return (
      <main className="grid h-full place-items-center p-6 text-center">
        {app.bootError ? (
          <div className="space-y-4">
            <p role="alert">Stolos could not start: {app.bootError}</p>
            <Button size="md" onClick={() => location.reload()}>Try again</Button>
          </div>
        ) : (
          <p className="text-ink-2">Starting</p>
        )}
      </main>
    );
  }

  const crew = run.plan.length > 0 || Object.keys(run.helpers).length > 0;
  const panelShown = narrow ? sheet === "panel" : panelHere ?? (!empty && (keepPanel || crew));
  const togglePanel = () => {
    if (narrow) return setSheet(panelShown ? null : "panel");
    setPanelHere(!panelShown);
    setKeepPanel(!panelShown);
  };

  // The closing dialog gives focus back to its button, where the first space he types would open it again.
  const addProject = async (path: string) => {
    await actions.addProject(path);
    flushSync(() => setAdding(false));
    if (window.matchMedia("(pointer: fine)").matches) messageBox()?.focus();
  };

  // On a run nothing was asked in yet, "New run" is that run: no second blank one.
  const newRun = (id: string) => {
    setSheet(null);
    if (session?.projectId === id && empty) return void messageBox()?.focus();
    setTab(null);
    setHelper(null);
    setPanelHere(null);
    void actions.newRun(id);
  };

  const left = (
    <Runs
      projects={state.projects}
      sessions={state.sessions}
      openId={openId}
      projectId={projectId}
      practising={state.learned?.practising?.title ?? null}
      onOpen={openRun}
      onNewRun={newRun}
      onAddProject={() => { setSheet(null); setAdding(true); }}
      onSearch={() => { setSheet(null); setSearching(true); }}
    />
  );
  const dark = document.documentElement.dataset.theme === "dark";
  const commands: Command[] = [
    ...(projectId ? [{ id: "new-run", icon: Plus, label: "New run", run: () => newRun(projectId) }] : []),
    { id: "add-project", icon: FolderPlus, label: "Add a project", run: () => setAdding(true) },
    { id: "settings", icon: Settings, label: "Settings", run: ui.openSettings },
    { id: "look", icon: dark ? Sun : Moon, label: dark ? "Switch to light" : "Switch to dark", run: () => setTheme(dark ? "light" : "dark") },
    { id: "panel", icon: PanelRight, label: panelShown ? "Hide the side panel" : "Show the side panel", run: togglePanel },
  ];
  const panel = (
    <Panel
      sessionId={openId}
      run={run}
      tab={tab ?? tabFor(run)}
      onTab={setTab}
      helper={helper}
      onHelper={setHelper}
      onClose={narrow ? () => setSheet(null) : undefined}
      vaultPath={state.settings.vaultPath.replace(state.home ?? "\0", "~")}
      lessons={state.learned ? { learned: state.learned, projectId, sessions: new Set(state.sessions.map((s) => s.id)), onOpenRun: openRun } : null}
    />
  );
  // Also shown when there is no run yet: that is when "Could not start a run" happens.
  const errorNote = error && (
    <div role="alert" className="mb-2 flex max-w-full items-start gap-2 rounded-card border border-bad-line bg-bad-soft py-2 pr-2 pl-4 text-left text-bad">
      <p className="min-w-0 flex-1 py-0.5 break-words">{error}</p>
      <button type="button" aria-label="Dismiss" onClick={() => setError("")} className="tap grid size-6 shrink-0 place-items-center rounded-chip"><X className="size-4" aria-hidden="true" /></button>
    </div>
  );
  const previous = state.sessions.filter((s) => s.projectId === projectId && s.id !== openId && s.turns > 0).sort(byAttention)[0] ?? null;

  return (
    <UiContext.Provider value={ui}>
      <PieceContext.Provider value={pieces}>
        <div className="flex h-full">
          {!phone && <div className="w-64 shrink-0">{left}</div>}
          <main className={cn("flex min-w-0 flex-1 flex-col bg-surface", !phone && "my-2 overflow-clip rounded-sheet shadow-sheet", !phone && !(panelShown && !narrow) && "mr-2")}>
            <ChatHeader title={title} project={session ? project?.name ?? "" : ""} empty={empty} run={run} narrow={phone} panelShown={panelShown} onMenu={() => setSheet("runs")} onPanel={togglePanel} />
            {app.offline && <p role="alert" className="bg-warn-soft px-5 py-2 text-warn">Lost touch with Stolos. Trying again.</p>}
            {!session ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
                {!loading && <Hello project={project?.name ?? ""} />}
                {!loading && <Button size="md" variant="primary" onClick={() => (project ? void actions.newRun(project.id) : setAdding(true))}>{project ? "New run" : "Add a project"}</Button>}
                <div className="mt-4">{errorNote}</div>
              </div>
            ) : (
              <>
                {empty
                  ? <div className="flex flex-1 basis-0 flex-col justify-end overflow-hidden"><Hello project={project?.name ?? ""} /></div>
                  : <Chat key={session.id} run={run} loading={loading} hasEarlier={hasEarlier} loadEarlier={loadEarlier} />}
                <div ref={dock} className={cn("relative z-1 mx-auto w-full max-w-190 shrink-0 px-3 pb-3 sm:px-5", !empty && "sm:pb-5")}>
                  {errorNote}
                  <Composer
                    key={session.id}
                    session={session}
                    running={run.running}
                    options={run.configOptions}
                    connections={connections}
                    draft={drafts[session.id] ?? NO_DRAFT}
                    setDraft={(draft) => setDrafts((d) => ({ ...d, [session.id]: draft }))}
                    onError={onError}
                  />
                </div>
                {empty && <div className="flex-[1.4] basis-0 overflow-y-auto"><Starters previous={previous} projectId={projectId} onOpen={openRun} onWrite={write} /></div>}
              </>
            )}
          </main>
          {!narrow && panelShown && <div className="beside w-95 shrink-0">{panel}</div>}
        </div>
        <Dialog open={phone && sheet === "runs"} onClose={() => setSheet(null)} label="Projects and runs" side="left" width={300}>{left}</Dialog>
        <Dialog open={narrow && sheet === "panel"} onClose={() => setSheet(null)} label="Side panel" side="right" width={400}>{panel}</Dialog>
        <Palette
          open={searching}
          onClose={() => setSearching(false)}
          sessions={state.sessions}
          projects={state.projects}
          commands={commands}
          onRun={openRun}
          onProject={(id) => {
            const latest = state.sessions.filter((s) => s.projectId === id).sort((a, b) => b.updatedAt - a.updatedAt)[0];
            if (latest) openRun(latest.id);
            else void actions.newRun(id);
          }}
        />
      </PieceContext.Provider>
      <DiffDialog sessionId={openId} target={diff} onClose={() => setDiff(null)} />
      <FolderDialog open={adding} onClose={() => setAdding(false)} onPick={addProject} />
      <SettingsDialog open={settings} onClose={() => setSettings(false)} theme={theme} onTheme={setTheme} connections={connections} practice={state.settings.practice !== false} today={state.learned?.today} vaultPath={state.settings.vaultPath} home={state.home} onSaved={app.refresh} />
    </UiContext.Provider>
  );
}