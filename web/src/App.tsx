// Three parts: projects and runs, the chat with the main agent on a sheet of its own, the fleet beside it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FolderPlus, Moon, PanelRight, Plus, Settings, Sun } from "lucide-react";
import { useAppState } from "@/app/useAppState";
import { useRun } from "@/app/useRun";
import { useActions } from "@/app/useActions";
import { useBeside } from "@/app/useBeside";
import { useConnections } from "@/app/useConnections";
import { useStart } from "@/app/useStart";
import { useStartTarget } from "@/app/useStartTarget";
import { startSender } from "@/app/start-run";
import { useTheme } from "@/app/useTheme";
import { UiContext } from "@/app/ui";
import { byAttention, Runs } from "@/components/left/Runs";
import { PieceContext } from "@/components/pieces/context";
import { Chat } from "@/components/chat/Chat";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { Composer, NO_DRAFT, type Draft } from "@/components/chat/Composer";
import { Hello, Starters, StartHello } from "@/components/chat/Start";
import { MODEL_MENU } from "@/components/chat/Pickers";
import { Panel, tabFor } from "@/components/side/Panel";
import { DiffDialog } from "@/components/dialogs/DiffDialog";
import { FolderDialog } from "@/components/dialogs/FolderDialog";
import { SettingsDialog } from "@/components/dialogs/SettingsDialog";
import { Boot } from "@/components/Boot";
import { ErrorNote } from "@/components/ErrorNote";
import { Palette, type Command } from "@/components/Palette";
import { Button } from "@/components/ui/Button";
import { api, errText } from "@/lib/api";
import { Dialog } from "@/components/ui/Dialog";
import { toMessageBox, useMediaQuery, useStored } from "@/lib/hooks";
import { runTitle } from "@/lib/format";
import { pendingAsks } from "@/lib/run-view";
import type { PromptImage, SessionRec } from "@/lib/types";
import { cn } from "@/lib/utils";

const messageBox = () => document.querySelector<HTMLTextAreaElement>("textarea[aria-label=Message]");

export default function App() {
  const app = useAppState();
  const [error, setError] = useState("");
  const onError = useCallback((text: string) => setError(text), []);
  const { openId, wanted, run, files, hasEarlier, loading, open, loadEarlier, setConfig, say, stopping } = useRun(app.listener, app.putSession, onError);
  const running = useRef(false);
  running.current = run.running;
  const { dock, leaving } = useStart();
  // All that shows a message is on its way happens in one moment: the chat, the list and the box.
  const sayFrom = useCallback((id: string, text: string, images: PromptImage[]) => {
    leaving();
    const settle = say(id, text, images);
    const takeBack = app.begin(id, text);
    return async (sent: boolean | null) => (await settle(sent)) || (takeBack(), false);
  }, [leaving, say, app.begin]);
  const actions = useActions({ openId, running, open, putSession: app.putSession, setState: app.setState, refresh: app.refresh, setConfig, say: sayFrom, stopping, onError });
  const connections = useConnections();
  const { theme, setTheme } = useTheme();

  const phone = useMediaQuery("(max-width: 759px)");
  const narrow = useMediaQuery("(max-width: 1099px)");
  const asks = pendingAsks(run).length;
  const empty = !run.items.length && !run.running && !asks;
  const crew = run.plan.length > 0 || Object.keys(run.helpers).length > 0;
  const beside = useBeside({ openId, crew, empty, narrow });
  const { sheet, setSheet } = beside;
  const [lastOpen, setLastOpen] = useStored<string | null>("stolos.run", null);
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const [searching, setSearching] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const state = app.state;
  const session = state?.sessions.find((s) => s.id === openId) ?? null;
  const [fallbackProject, setFallbackProject] = useState<string | null>(null);
  const [freshDraft, setFreshDraft] = useState<Draft>(NO_DRAFT);
  const projectId = session ? (session.noProject ? null : session.projectId) : fallbackProject ?? state?.projects[0]?.id ?? null;
  const project = state?.projects.find((p) => p.id === projectId) ?? null;
  const draft = session ? drafts[session.id] ?? NO_DRAFT : NO_DRAFT;
  const startTarget = useStartTarget({
    sessionId: session?.id ?? null,
    text: draft.text,
    enabled: Boolean(session && empty && !loading),
    current: project ? { name: project.name, path: project.path } : null,
  });
  const startId = state?.projects.find((p) => startTarget.target && p.path === startTarget.target.path)?.id ?? projectId;

  // With no folder at all, his first words make a run with no project, in an empty folder of Stolos.
  const sendFresh = async (text: string, images: PromptImage[]): Promise<boolean> => {
    try {
      const r = await api<{ session: SessionRec }>("/api/sessions", {});
      app.putSession(r.session);
      await open(r.session.id);
      return actions.sendTo(r.session.id, text, images);
    } catch (e) {
      onError("Could not start a run: " + errText(e));
      return false;
    }
  };

  // The start screen starts in the folder his words name, adding it when it is only in his notes.
  const startSend = startSender({
    resolve: startTarget.resolve, project, session, state,
    onState: (next) => app.setState((before) => (before ? { ...next, learned: before?.learned } as typeof before : before)),
    putSession: app.putSession, open, sendHere: actions.send, sendTo: actions.sendTo, onError,
  });

  const openRun = useCallback((id: string) => {
    setSheet(null);
    setError("");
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
    setFallbackProject(session.noProject ? null : session.projectId);
  }, [session?.id]);

  // The run that was open is gone (deleted, or its project removed).
  useEffect(() => {
    if (state && openId && !loading && !state.sessions.some((s) => s.id === openId)) void open(null);
  }, [state?.sessions, openId, loading]);

  const title = session ? runTitle(session.title) : "Stolos";
  useEffect(() => {
    document.title = (asks ? "Needs you · " : "") + (session ? title + " · " : "") + "Stolos";
  }, [asks, title, session?.id]);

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
    showDiff: (turn: string, path?: string) => beside.setDiff({ turn, path }),
    showHelper: (id: string) => {
      beside.setHelper(id);
      beside.setTab("fleet");
      beside.show();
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
  }), [actions, write, beside.show, connections.load]);

  // Pictures and pages in a reply come from this project; only a row of the chat may send.
  const root = project?.path ?? null;
  const { openLocal } = actions;
  const pieces = useMemo(() => ({ send: null, answered: null, base: files, root, openLocal }), [files, root, openLocal]);

  if (!state) return <Boot error={app.bootError} />;
  // Nothing is asked of him while the run he had open is still on its way.
  const opening = loading || (!booted.current && state.sessions.length > 0);

  // The closing dialog gives focus back to its button, where the first space he types would open it again.
  const addProject = async (path: string) => {
    await actions.addProject(path);
    flushSync(() => setAdding(false));
    toMessageBox();
  };

  // A run nothing was asked in yet is the new run: no second blank one in a project.
  const newRun = (id: string) => {
    setSheet(null);
    if (session?.projectId === id && empty) return void messageBox()?.focus();
    const blank = state.sessions.find((s) => s.projectId === id && !s.turns && s.status === "idle");
    if (blank) return openRun(blank.id);
    void actions.newRun(id);
  };

  const left = (
    <Runs
      projects={state.projects}
      sessions={state.sessions}
      openId={wanted}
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
    { id: "panel", icon: PanelRight, label: beside.shown ? "Hide the side panel" : "Show the side panel", run: beside.toggle },
  ];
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
  // Also shown when there is no run yet: that is when "Could not start a run" happens.
  const errorNote = <ErrorNote text={error} onClose={() => setError("")} />;
  const previous = state.sessions.filter((s) => s.projectId === startId && s.id !== openId && s.turns > 0).sort(byAttention)[0] ?? null;

  return (
    <UiContext.Provider value={ui}>
      <PieceContext.Provider value={pieces}>
        <div className="flex h-full">
          {!phone && <div className="w-64 shrink-0">{left}</div>}
          <main className={cn("flex min-w-0 flex-1 flex-col bg-surface", !phone && "my-2 mr-2 overflow-clip rounded-sheet shadow-sheet")}>
            <ChatHeader title={title} project={session ? project?.name ?? "" : ""} empty={empty} run={run} narrow={phone} panelShown={beside.shown} onMenu={() => setSheet("runs")} onPanel={beside.toggle} />
            {app.offline && <p role="alert" className="bg-warn-soft px-5 py-2 text-warn">Lost touch with Stolos. Trying again.</p>}
            {!session ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
                {!opening && <Hello project={project?.name ?? ""} />}
                {!opening && (project
                  ? <Button size="md" variant="primary" onClick={() => void actions.newRun(project.id)}>New run</Button>
                  : (
                    <>
                      <div className="mt-5 w-full max-w-190 text-left">
                        <Composer
                          key="new"
                          session={null}
                          running={false}
                          options={[]}
                          connections={connections}
                          draft={freshDraft}
                          setDraft={setFreshDraft}
                          onError={onError}
                          onSend={sendFresh}
                        />
                      </div>
                      <Button className="mt-4" size="md" variant="primary" onClick={() => setAdding(true)}>Add a project</Button>
                    </>
                  ))}
                <div className="mt-4">{errorNote}</div>
              </div>
            ) : (
              <>
                {empty
                  ? (
                    <div className="flex flex-1 basis-0 flex-col justify-end overflow-hidden">
                      <StartHello
                        target={startTarget.target}
                        current={project}
                        projects={state.projects}
                        onPick={(p) => startTarget.pick({ name: p.name, path: p.path })}
                        onAdd={() => { setSheet(null); setAdding(true); }}
                      />
                    </div>
                  )
                  : <Chat key={session.id} sessionId={session.id} run={run} hasEarlier={hasEarlier} loadEarlier={loadEarlier} />}
                <div ref={dock} className={cn("relative z-1 mx-auto w-full max-w-190 shrink-0 px-3 pb-3 sm:px-5", !empty && "sm:pb-5")}>
                  {errorNote}
                  <Composer
                    key={session.id}
                    session={session}
                    running={run.running}
                    options={run.configOptions}
                    connections={connections}
                    draft={draft}
                    setDraft={(next) => setDrafts((d) => ({ ...d, [session.id]: typeof next === "function" ? next(d[session.id] ?? NO_DRAFT) : next }))}
                    onError={onError}
                    onSend={empty ? startSend : undefined}
                  />
                </div>
                {empty && <div className="flex-[1.4] basis-0 overflow-y-auto"><Starters previous={previous} projectId={startId} onOpen={openRun} onWrite={write} /></div>}
              </>
            )}
          </main>
          {beside.how && <div className="beside" data-how={beside.how} inert={beside.how === "leaving"}>{panel}</div>}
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
      <DiffDialog sessionId={openId} target={beside.diff} onClose={() => beside.setDiff(null)} />
      <FolderDialog open={adding} onClose={() => setAdding(false)} onPick={addProject} />
      <SettingsDialog open={settings} onClose={() => setSettings(false)} theme={theme} onTheme={setTheme} connections={connections} practice={state.settings.practice !== false} today={state.learned?.today} vaultPath={state.settings.vaultPath} home={state.home} onSaved={app.refresh} />
    </UiContext.Provider>
  );
}