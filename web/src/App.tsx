// Three calm parts: projects and runs, the chat on its own sheet, and the fleet beside it; IDE drawers stay closed until asked.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAppShortcuts, type Move } from "@/app/useAppShortcuts";
import { useSeen } from "@/app/useRunList";
import { useListed } from "@/app/blank";
import { useAppState } from "@/app/useAppState";
import { useDrawers } from "@/app/useDrawers";
import { useLocalLinks } from "@/lib/preview-ask";
import { useRun } from "@/app/useRun";
import { useActions } from "@/app/useActions";
import { useBeside } from "@/app/useBeside";
import { useConnections } from "@/app/useConnections";
import { useStart } from "@/app/useStart";
import { useStartTarget } from "@/app/useStartTarget";
import { startSender } from "@/app/start-run";
import { appCommands } from "@/app/commands";
import { runMoves } from "@/app/moves";
import { useTheme } from "@/app/useTheme";
import { UiContext } from "@/app/ui";
import { Runs } from "@/components/left/Runs";
import { byAttention } from "@/lib/run-order";
import { PieceContext } from "@/components/pieces/context";
import { Chat } from "@/components/chat/Chat";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { Composer } from "@/components/chat/Composer";
import { NoRunView } from "@/components/chat/NoRunView";
import { MemoryUse } from "@/components/chat/MemoryRing";
import { Starters, StartHello } from "@/components/chat/Start";
import { MODEL_MENU } from "@/components/chat/picker-place";
import { DrawerShell } from "@/components/drawers/DrawerShell";
import { Panel, tabFor } from "@/components/side/Panel";
import { DiffDialog } from "@/components/dialogs/DiffDialog";
import { FolderDialog } from "@/components/dialogs/FolderDialog";
import { SettingsDialog } from "@/components/dialogs/SettingsDialog";
import { Boot } from "@/components/Boot";
import { ErrorNote } from "@/components/ErrorNote";
import { ResizeHandle } from "@/components/ui/ResizeHandle";
import { Palette } from "@/components/Palette";
import { Dialog } from "@/components/ui/Dialog";
import { setDraft } from "@/lib/drafts";
import { toMessageBox, useMediaQuery, useStored } from "@/lib/hooks";
import { runTitle } from "@/lib/format";
import { openQuestions, pendingAsks } from "@/lib/run-view";
import type { DrawerId, PromptImage, SessionRec } from "@/lib/types";
import { cn } from "@/lib/utils";

const PANEL_SHEET = { name: "panel-sheet", label: "Resize the side panel", min: 320, max: 900 };
const messageBox = () => document.querySelector<HTMLTextAreaElement>("textarea[aria-label=Message]");

export default function App() {
  const app = useAppState();
  const [error, setError] = useState("");
  const onError = useCallback((text: string) => setError(text), []);
  const { openId, wanted, run, files, hasEarlier, loading, open, loadEarlier, setConfig, say, stopping } = useRun(app.listener, app.putSession, onError);
  const running = useRef(false);
  running.current = run.running;
  const asked = useRef<string[]>([]);
  asked.current = openQuestions(run).map((a) => a.id);
  const { dock, leaving } = useStart();
  const sayFrom = useCallback((id: string, text: string, images: PromptImage[], steer?: boolean) => {
    leaving();
    const settle = say(id, text, images, steer);
    const takeBack = app.begin(id, text);
    return async (sent: boolean | null) => (await settle(sent)) || (takeBack(), false);
  }, [leaving, say, app.begin]);
  const actions = useActions({ openId, running, asked, open, putSession: app.putSession, setState: app.setState, refresh: app.refresh, setConfig, say: sayFrom, stopping, onError });
  const connections = useConnections();
  const { theme, setTheme } = useTheme();
  const phone = useMediaQuery("(max-width: 759px)");
  // The chat keeps 640 px: below these widths the columns beside it could no longer give way far enough.
  const narrow = useMediaQuery("(max-width: 1147px)");
  const [listHidden, setListHidden] = useStored("stolos.runs-hidden", false);
  const asks = pendingAsks(run).length;
  const empty = !run.items.length && !run.running && !asks;
  const crew = run.plan.length > 0 || Object.keys(run.helpers).length > 0;
  const beside = useBeside({ openId, crew, empty, narrow });
  const { sheet, setSheet } = beside;
  const overlayDrawer = useMediaQuery(beside.shown && !narrow ? "(max-width: 1479px)" : "(max-width: 1279px)");
  const toggleList = () => (phone ? setSheet(sheet === "runs" ? null : "runs") : setListHidden(!listHidden));
  const drawers = useDrawers(openId);
  const [lastOpen, setLastOpen] = useStored<string | null>("stolos.run", null);
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const [searching, setSearching] = useState(false);
  const [fallbackProject, setFallbackProject] = useState<string | null>(null);

  const state = app.state;
  const session = state?.sessions.find((s) => s.id === openId) ?? null;
  useSeen(session);
  const listed = useListed(state?.sessions, openId, wanted);
  const projectId = session ? (session.noProject ? null : session.projectId) : fallbackProject ?? state?.projects[0]?.id ?? null;
  const project = state?.projects.find((p) => p.id === projectId) ?? null;
  const startTarget = useStartTarget({
    sessionId: session?.id ?? null,
    enabled: Boolean(session && empty && !loading),
    current: project ? { name: project.name, path: project.path } : null,
  });
  const startId = state?.projects.find((p) => startTarget.target && p.path === startTarget.target.path)?.id ?? projectId;

  const openFresh = useCallback(async (next: SessionRec, text: string, images: PromptImage[]) => {
    app.putSession(next);
    await open(next.id);
    return actions.sendTo(next.id, text, images);
  }, [app.putSession, open, actions.sendTo]);

  const startSend = startSender({
    resolve: startTarget.resolve, project, session, state,
    onState: (next) => app.setState((before) => (before ? { ...next, learned: before.learned } as typeof before : before)),
    putSession: app.putSession, open, sendHere: actions.send, sendTo: actions.sendTo, onError,
  });

  const openRun = useCallback((id: string) => {
    setSheet(null);
    setError("");
    void open(id);
  }, [open, setSheet]);

  const toggleSearch = useCallback(() => {
    setSheet(null);
    setSearching((on) => !on);
  }, [setSheet]);

  const toggleDrawer = useCallback((id: DrawerId) => {
    if (!openId) return;
    setSheet(null);
    drawers.toggle(id);
  }, [openId, setSheet, drawers.toggle]);

  const moveKeys = useRef<Record<Move, () => void> | null>(null);
  useAppShortcuts({ onSearch: toggleSearch, onDrawer: toggleDrawer, onCloseDrawer: drawers.close, drawerOpen: Boolean(drawers.active), moves: moveKeys });

  const booted = useRef(false);
  useEffect(() => {
    if (!state || booted.current) return;
    booted.current = true;
    // The run he had open. The first time here it is the newest of the first project, so the list starts at its top.
    const newest = [...state.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
    const first = newest.find((s) => s.id === lastOpen) ?? state.projects.flatMap((p) => newest.filter((s) => s.projectId === p.id))[0] ?? newest[0];
    if (first) openRun(first.id);
  }, [state, lastOpen, openRun]);

  useEffect(() => {
    if (!session) return;
    setLastOpen(session.id);
    setFallbackProject(session.noProject ? null : session.projectId);
  }, [session?.id, session?.noProject, session?.projectId, setLastOpen]);

  useEffect(() => {
    if (state && openId && !loading && !state.sessions.some((s) => s.id === openId)) void open(null);
  }, [state?.sessions, openId, loading, open]);

  const title = session ? runTitle(session.title) : "Stolos";
  useEffect(() => {
    document.title = (asks ? "Needs you · " : "") + (session ? title + " · " : "") + "Stolos";
  }, [asks, title, session?.id]);

  const write = useCallback((text: string) => {
    setSheet(null);
    if (openId) setDraft(openId, (now) => ({ text, images: now.images }));
    requestAnimationFrame(() => {
      const box = messageBox();
      box?.focus();
      box?.setSelectionRange(text.length, text.length);
    });
  }, [openId, setSheet]);

  const ui = useMemo(() => ({
    actions,
    write,
    showDiff: (turn: string, path?: string) => beside.setDiff({ turn, path }),
    showHelper: (id: string) => { beside.setHelper(id); beside.setTab("fleet"); beside.show(); },
    openSettings: () => { setSheet(null); void connections.load(); setSettings(true); },
    openModels: () => document.getElementById(MODEL_MENU)?.showPopover(),
    showAsk: (id: string) => {
      setSheet(null);
      requestAnimationFrame(() => {
        const card = document.querySelector('[data-ask="' + CSS.escape(id) + '"]');
        card?.scrollIntoView({ block: "center" });
        card?.querySelector("button")?.focus({ preventScroll: true });
      });
    },
    activeDrawer: drawers.active,
    openDrawer: drawers.open,
    toggleDrawer,
    closeDrawer: drawers.close,
  }), [actions, write, beside.setDiff, beside.setHelper, beside.setTab, beside.show, setSheet, connections.load, drawers.active, drawers.open, toggleDrawer, drawers.close]);

  // Back where he types, as after the model picker.
  const closeSettings = () => {
    setSettings(false);
    requestAnimationFrame(toMessageBox);
  };
  const root = project?.path ?? null;
  const openLocal = useLocalLinks(openId, drawers.open, actions.openLocal);
  const pieces = useMemo(() => ({ send: null, answered: null, base: files, root, openLocal }), [files, root, openLocal]);

  if (!state) return <Boot error={app.bootError} />;
  const opening = loading || (!booted.current && state.sessions.length > 0);
  const addProject = async (path: string) => {
    await actions.addProject(path);
    flushSync(() => setAdding(false));
    toMessageBox();
  };
  const moves = runMoves({ state, listed, session, openId, projectId, running: run.running, open: openRun, create: actions.newRun, stop: actions.stop, refresh: app.refresh, toggleList });
  moveKeys.current = moves.keys;
  const newRun = (id: string) => (setSheet(null), moves.newRun(id));

  const left = (
    <Runs projects={state.projects} sessions={listed} openId={wanted} projectId={projectId} practising={state.learned?.practising?.title ?? null} onOpen={openRun} onNewRun={newRun} onAddProject={() => { setSheet(null); setAdding(true); }} onSearch={() => { setSheet(null); setSearching(true); }} />
  );
  const commands = appCommands({
    newRun: projectId ? () => newRun(projectId) : null,
    drawer: session ? { active: drawers.active, toggle: toggleDrawer } : null,
    addProject: () => setAdding(true),
    settings: ui.openSettings,
    setTheme,
    panel: { shown: beside.shown, toggle: beside.toggle },
    runList: { shown: phone ? sheet === "runs" : !listHidden, toggle: toggleList },
    move: moves.move,
    stop: run.running ? () => void actions.stop() : null,
    // After the list he picked this from has gone.
    models: () => requestAnimationFrame(ui.openModels),
  });
  const panel = (
    <Panel
      sessionId={openId}
      run={run}
      tab={beside.tab ?? tabFor(run)}
      onTab={beside.setTab}
      helper={beside.helper}
      onHelper={beside.setHelper}
      onClose={narrow ? () => setSheet(null) : undefined}
      vaultPath={state.settings.vaultPath.replace(state.home ?? "\0", "~")}
      lessons={state.learned ? { learned: state.learned, projectId, sessions: new Set(state.sessions.map((s) => s.id)), onOpenRun: openRun } : null}
    />
  );
  const errorNote = <ErrorNote text={error} onClose={() => setError("")} />;
  const previous = state.sessions.filter((s) => s.projectId === startId && s.id !== openId && s.turns > 0).sort(byAttention)[0] ?? null;

  return (
    <UiContext.Provider value={ui}>
      <PieceContext.Provider value={pieces}>
        <div className="app-row flex h-full">
          {!phone && !listHidden && (
            <div className="column-left">
              {left}
              <ResizeHandle name="left" label="Resize the run list" edge="right" min={200} max={440} />
            </div>
          )}
          <main className={cn("flex flex-1 flex-col bg-surface", phone ? "min-w-0" : "chat-column my-2 mr-2 overflow-clip rounded-sheet shadow-sheet", !phone && listHidden && "ml-2")}>
            <ChatHeader title={title} project={session ? project?.name ?? "" : ""} empty={empty} hasSession={Boolean(session)} run={run} narrow={phone} runsAway={phone || listHidden} panelShown={beside.shown} activeDrawer={drawers.active} onMenu={toggleList} onDrawer={toggleDrawer} onPanel={beside.toggle} />
            {app.offline && <p role="alert" className="bg-warn-soft px-5 py-2 text-warn">Lost touch with Stolos. Trying again.</p>}
            {!session ? (
              <NoRunView opening={opening} project={project} projects={state.projects} defaultModel={state.settings.model} connections={connections} onNewRun={newRun} onAddProject={() => setAdding(true)} onState={(next) => app.setState((before) => ({ ...next, learned: before?.learned }))} onOpenFresh={openFresh} onError={onError} errorNote={errorNote} />
            ) : (
              <>
                {empty ? (
                  <div className="flex flex-1 basis-0 flex-col justify-end overflow-hidden">
                    <StartHello target={startTarget.target} current={project} projects={state.projects} onPick={(p) => startTarget.pick({ name: p.name, path: p.path })} onAdd={() => { setSheet(null); setAdding(true); }} />
                  </div>
                ) : (
                  <Chat key={session.id} sessionId={session.id} run={run} models={connections.connections} hasEarlier={hasEarlier} loadEarlier={loadEarlier} />
                )}
                <div ref={dock} className={cn("relative z-1 mx-auto w-full max-w-190 shrink-0 px-3 pb-3 sm:px-5", !empty && "sm:pb-5")}>
                  {errorNote}
                  <MemoryUse.Provider value={run.usage}>
                    <Composer key={session.id} session={session} folder={projectId} running={run.running} question={asked.current.length > 0} options={run.configOptions} connections={connections} onError={onError} onSend={empty ? startSend : undefined} />
                  </MemoryUse.Provider>
                </div>
                {empty && <div className="flex-[1.4] basis-0 overflow-y-auto"><Starters previous={previous} projectId={startId} onOpen={openRun} onWrite={write} /></div>}
              </>
            )}
          </main>
          <DrawerShell active={drawers.active} overlay={overlayDrawer} session={session} run={run} previewBase={files} onSelect={drawers.open} onClose={drawers.close} />
          {beside.how && (
            <div className="beside" data-how={beside.how} inert={beside.how === "leaving"}>
              {panel}
              <ResizeHandle name="panel" label="Resize the side panel" edge="left" min={300} max={720} />
            </div>
          )}
        </div>
        <Dialog open={phone && sheet === "runs"} onClose={() => setSheet(null)} label="Projects and runs" side="left" width={300}>{left}</Dialog>
        <Dialog open={narrow && sheet === "panel"} onClose={() => setSheet(null)} label="Side panel" side="right" width={400} resize={PANEL_SHEET}>{panel}</Dialog>
        <Palette
          open={searching}
          onClose={() => setSearching(false)}
          sessions={listed}
          projects={state.projects}
          commands={commands}
          onRun={openRun}
          onProject={(id) => {
            const latest = listed.filter((s) => s.projectId === id).sort((a, b) => b.updatedAt - a.updatedAt)[0];
            if (latest) openRun(latest.id);
            else newRun(id);
          }}
        />
      </PieceContext.Provider>
      <DiffDialog sessionId={openId} target={beside.diff} onClose={() => beside.setDiff(null)} />
      <FolderDialog open={adding} onClose={() => setAdding(false)} onPick={addProject} />
      <SettingsDialog open={settings} onClose={closeSettings} theme={theme} onTheme={setTheme} connections={connections} practice={state.settings.practice !== false} today={state.learned?.today} evolution={state.learned?.evolution} vaultPath={state.settings.vaultPath} home={state.home} onSaved={app.refresh} />
    </UiContext.Provider>
  );
}
