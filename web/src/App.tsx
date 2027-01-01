// Three calm parts: projects and runs, the chat on its own sheet, and one side beside it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useAppShortcuts, type Move } from "@/app/useAppShortcuts";
import { useSeen } from "@/app/useRunList";
import { useListed } from "@/app/blank";
import { useAppState } from "@/app/useAppState";
import { useLocalLinks } from "@/lib/preview-ask";
import { useRun } from "@/app/useRun";
import { useActions } from "@/app/useActions";
import type { Find } from "@/app/useFind";
import { toAsk, toWords } from "@/app/on-screen";
import { LIST_YIELDS, SIDE_COVERS, useSide } from "@/app/useSide";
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
import { Panel } from "@/components/side/Panel";
import { DiffDialog } from "@/components/dialogs/DiffDialog";
import { FolderDialog } from "@/components/dialogs/FolderDialog";
import { SettingsDialog } from "@/components/dialogs/SettingsDialog";
import { Boot } from "@/components/Boot";
import { ErrorNote } from "@/components/ErrorNote";
import { ResizeHandle } from "@/components/ui/ResizeHandle";
import { Palette } from "@/components/Palette";
import { Dialog } from "@/components/ui/Dialog";
import { setDraft, takeWords } from "@/lib/drafts";
import { toMessageBox, useMediaQuery, useStored } from "@/lib/hooks";
import { runTitle } from "@/lib/format";
import { approvals, openQuestions, pendingAsks, workingHelpers } from "@/lib/run-view";
import type { PromptImage, SessionRec } from "@/lib/types";
import { cn } from "@/lib/utils";

// Docked or over the chat, the side has one remembered width.
const SIDE_SHEET = { name: "panel", label: "Resize the side panel", min: 360, max: 900 };

export default function App() {
  const app = useAppState();
  const [error, setError] = useState("");
  const { openId, wanted, run, files, hasEarlier, loading, open, loadEarlier, setConfig, say, stopping } = useRun(app.listener, app.putSession, setError);
  const running = useRef(false);
  running.current = run.running;
  const waiting = { questions: openQuestions(run), approvals: approvals(run) };
  const asked = useRef(waiting);
  asked.current = waiting;
  const [find, setFind] = useState<Find | null>(null);
  const { dock, leaving } = useStart();
  const sayFrom = useCallback((id: string, text: string, images: PromptImage[], steer?: boolean) => {
    leaving();
    setError("");
    const settle = say(id, text, images, steer);
    const takeBack = app.begin(id, text);
    return async (sent: boolean | null) => (await settle(sent)) || (takeBack(), false);
  }, [leaving, say, app.begin]);
  const actions = useActions({ openId, running, asked, open, putSession: app.putSession, setState: app.setState, refresh: app.refresh, setConfig, say: sayFrom, stopping, onError: setError });
  const connections = useConnections(app.offers);
  const { theme, setTheme } = useTheme();
  const phone = useMediaQuery("(max-width: 759px)");
  const [listHidden, setListHidden] = useStored("stolos.runs-hidden", false);
  const narrow = useMediaQuery(SIDE_COVERS), yields = useMediaQuery(LIST_YIELDS);
  const asks = pendingAsks(run).length;
  const empty = !run.items.length && !run.running && !asks;
  const crew = run.plan.length > 0 || Object.keys(run.helpers).length > 0;
  const side = useSide({ openId, crew, empty, narrow });
  const { sheet, setSheet } = side;
  /** No room for the run list: its button brings it over the chat. */
  const listAway = phone || (yields && !narrow && side.shown);
  const noList = listAway || listHidden;
  const toggleList = () => (listAway ? setSheet(sheet === "runs" ? null : "runs") : setListHidden(!listHidden));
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
    putSession: app.putSession, open, sendHere: actions.send, sendTo: actions.sendTo, onError: setError, moved: side.carry,
  });

  const openRun = useCallback((id: string, look?: Omit<Find, "run">) => {
    setSheet(null);
    setError("");
    setFind(look ? { ...look, run: id } : null);
    void open(id);
  }, [open, setSheet]);

  const toggleSearch = useCallback(() => {
    setSheet(null);
    setSearching((on) => !on);
  }, [setSheet]);

  const moveKeys = useRef<Record<Move, () => void> | null>(null);
  useAppShortcuts({ onSearch: toggleSearch, onTab: side.press, moves: moveKeys });

  const booted = useRef(false);
  useEffect(() => {
    if (!state || booted.current) return;
    booted.current = true;
    // The run the address names, or the one he had open. The first time here it is the newest of the first project, so the list starts at its top.
    const newest = [...state.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
    const named = new URLSearchParams(location.search).get("run");
    if (named) history.replaceState(null, "", location.pathname);
    const first = newest.find((s) => s.id === (named ?? lastOpen)) ?? state.projects.flatMap((p) => newest.filter((s) => s.projectId === p.id))[0] ?? newest[0];
    if (first) openRun(first.id);
  }, [state, lastOpen, openRun]);

  useEffect(() => {
    if (!session) return;
    setLastOpen(session.id);
    setFallbackProject(session.noProject ? null : session.projectId);
    if (!session.turns) takeWords(session.id);
  }, [session?.id, session?.noProject, session?.projectId, setLastOpen]);

  useEffect(() => {
    if (state && openId && !loading && !state.sessions.some((s) => s.id === openId)) void open(null);
  }, [state?.sessions, openId, loading, open]);

  const title = session ? runTitle(session.title) : "Stolos";
  useEffect(() => {
    document.title = (asks ? "Needs you · " : "") + (session ? title + " · " : "") + "Stolos";
  }, [asks, title, session?.id]);

  const write = useCallback((text: string) => {
    flushSync(() => {
      setSheet(null);
      if (openId) setDraft(openId, (now) => ({ text, images: now.images }));
    });
    toWords(text.length);
  }, [openId, setSheet]);

  const ui = useMemo(() => ({
    actions,
    write,
    showDiff: (turn: string, path?: string) => side.setDiff({ turn, path }),
    showHelper: (id: string) => { side.setHelper(id); side.open("fleet", false); },
    openSettings: () => { setSheet(null); void connections.load(); setSettings(true); },
    openModels: () => document.getElementById(MODEL_MENU)?.showPopover(),
    showAsk: (id: string) => { setSheet(null); toAsk(id); },
    find: (look: Omit<Find, "run">) => { setSheet(null); if (openId) setFind({ ...look, run: openId }); },
  }), [actions, write, openId, side.setDiff, side.setHelper, side.open, setSheet, connections.load]);

  // Back where he types, as after the model picker.
  const closeSettings = () => {
    setSettings(false);
    requestAnimationFrame(toMessageBox);
  };
  const root = project?.path ?? null;
  const openLocal = useLocalLinks(openId, side.open, actions.openLocal);
  const pieces = useMemo(() => ({ send: null, answered: null, base: files, root, openLocal }), [files, root, openLocal]);

  if (!state) return <Boot error={app.bootError} />;
  const opening = loading || (!booted.current && state.sessions.length > 0);
  const addProject = async (path: string) => {
    await actions.addProject(path);
    flushSync(() => setAdding(false));
    toMessageBox();
  };
  const moves = runMoves({ state, listed, session, openId, projectId, running: run.running, open: openRun, create: (id) => (setError(""), actions.newRun(id)), stop: actions.stop, refresh: app.refresh, toggleList, put: app.putSession, forget: side.forget });
  moveKeys.current = moves.keys;
  const newRun = (id: string) => (setSheet(null), setError(""), moves.newRun(id));

  const left = (
    <Runs projects={state.projects} sessions={listed} openId={wanted} projectId={projectId} practising={state.learned?.practising?.title ?? null} onOpen={openRun} onNewRun={newRun} onAddProject={() => { setSheet(null); setAdding(true); }} onSearch={() => { setSheet(null); setSearching(true); }} />
  );
  const commands = appCommands({
    newRun: projectId ? () => newRun(projectId) : null,
    side: session ? { showing: side.shown ? side.tab : null, press: side.press } : null,
    addProject: () => setAdding(true),
    settings: ui.openSettings,
    setTheme,
    panel: { shown: side.shown, toggle: side.toggle },
    runList: { shown: listAway ? sheet === "runs" : !listHidden, toggle: toggleList },
    move: moves.move,
    stop: run.running ? () => void actions.stop() : null,
    // After the list he picked this from has gone.
    models: () => requestAnimationFrame(ui.openModels),
  });
  const panel = (
    <Panel
      sessionId={session?.id ?? null}
      inOpenCode={Boolean(session?.inOpenCode)}
      run={run}
      more={hasEarlier}
      tab={side.tab}
      onTab={side.choose}
      helper={side.helper}
      onHelper={side.setHelper}
      onClose={side.toggle}
      previewBase={files}
      lessons={state.learned ? { learned: state.learned, projectId, sessions: new Set(state.sessions.map((s) => s.id)), onOpenRun: openRun } : null}
    />
  );
  const errorNote = (
    <>
      <ErrorNote text={error} onClose={() => setError("")} />
      <ErrorNote text={app.kept} quiet onClose={() => app.setKept("")} />
    </>
  );
  const previous = state.sessions.filter((s) => s.projectId === startId && s.id !== openId && s.turns > 0).sort(byAttention)[0] ?? null;

  return (
    <UiContext.Provider value={ui}>
      <PieceContext.Provider value={pieces}>
        <div className="app-row flex h-full">
          {!noList && (
            <div className="column-left">
              {left}
              <ResizeHandle name="left" label="Resize the run list" edge="right" min={200} max={440} />
            </div>
          )}
          <main className={cn("flex flex-col bg-surface", phone ? "min-w-0 flex-1" : "chat-column my-2 mr-2 overflow-clip rounded-sheet shadow-sheet", !phone && noList && "ml-2")}>
            <ChatHeader title={title} project={session ? project?.name ?? "" : ""} empty={empty} run={run} narrow={phone} openId={openId} runsAway={noList ? listed : null} sideShown={side.shown && !narrow} onMenu={toggleList} onSide={side.toggle} />
            {app.offline && <p role="alert" className="bg-warn-soft px-5 py-2 text-warn">Lost touch with Stolos. Trying again.</p>}
            {!session ? (
              <NoRunView opening={opening} project={project} projects={state.projects} defaultModel={state.settings.model} connections={connections} onAddProject={() => setAdding(true)} onState={(next) => app.setState((before) => ({ ...next, learned: before?.learned }))} onOpenFresh={openFresh} onError={setError} errorNote={errorNote} />
            ) : (
              <>
                {empty ? (
                  <div className="flex flex-1 basis-0 flex-col justify-end overflow-hidden">
                    <StartHello target={startTarget.target} current={project} projects={state.projects} onPick={(p) => startTarget.pick({ name: p.name, path: p.path })} onAdd={() => { setSheet(null); setAdding(true); }} />
                  </div>
                ) : (
                  <Chat key={session.id} sessionId={session.id} run={run} models={connections.connections} hasEarlier={hasEarlier} loadEarlier={loadEarlier} find={find?.run === session.id && !loading ? find : null} onFound={() => setFind(null)} />
                )}
                <div ref={dock} className={cn("relative z-1 mx-auto w-full max-w-190 shrink-0 px-3 pb-3 sm:px-5", !empty && "sm:pb-5")}>
                  {errorNote}
                  <MemoryUse.Provider value={run.usage}>
                    <Composer key={session.id} session={session} folder={projectId} running={run.running} helping={workingHelpers(run).some((h) => h.stops)} waits={waiting.questions.length ? "answer" : waiting.approvals.length ? "yes" : null} options={run.configOptions} connections={connections} onError={setError} onSend={empty ? startSend : undefined} />
                  </MemoryUse.Provider>
                </div>
                {empty && <div className="flex-[1.4] basis-0 overflow-y-auto"><Starters previous={previous} projectId={startId} onOpen={openRun} onWrite={write} /></div>}
              </>
            )}
          </main>
          {side.how && (
            <div className="beside" data-how={side.how} inert={side.how === "leaving"}>
              {panel}
              <ResizeHandle name="panel" label="Resize the side panel" edge="left" min={360} max={900} />
            </div>
          )}
        </div>
        <Dialog open={listAway && sheet === "runs"} onClose={() => setSheet(null)} label="Projects and runs" side="left" width={300}>{left}</Dialog>
        <Dialog open={narrow && sheet === "side"} onClose={() => setSheet(null)} label="Side panel" side="right" width={480} resize={SIDE_SHEET}>{panel}</Dialog>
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
          onNewRun={newRun}
        />
      </PieceContext.Provider>
      <DiffDialog sessionId={openId} target={side.diff} onClose={() => side.setDiff(null)} />
      <FolderDialog open={adding} onClose={() => setAdding(false)} onPick={addProject} />
      <SettingsDialog open={settings} onClose={closeSettings} theme={theme} onTheme={setTheme} connections={connections} notify={state.settings.notify !== false} practice={state.settings.practice !== false} today={state.learned?.today} evolution={state.learned?.evolution} vaultPath={state.settings.vaultPath} home={state.home} onSaved={app.refresh} />
    </UiContext.Provider>
  );
}
