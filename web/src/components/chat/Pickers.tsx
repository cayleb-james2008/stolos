// Under the message box: the model with its thinking level, and the permission mode.
import { memo, useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Menu, MENU_ITEM } from "@/components/ui/Menu";
import { useUi } from "@/app/ui";
import { currentEffort, currentModel, EFFORT_IDS } from "@/lib/models";
import { CYCLE } from "@/app/shortcuts";
import { MemoryRing } from "./MemoryRing.tsx";
import { ModelPicker } from "./ModelPicker.tsx";
import type { Connections } from "@/app/useConnections";
import type { ConfigOption, ConnectionId, ConnectionInfo, SessionRec } from "@/lib/types";

export type PendingChoice = {
  connection?: ConnectionId;
  model?: string;
  effort?: string;
  mode?: string;
};

const MODES = [
  { id: "auto", name: "Auto", what: "Works in the project on its own and asks before anything outside it." },
  { id: "ask", name: "Ask first", what: "Asks before each change and command." },
  { id: "full-access", name: "Whole computer", what: "No limits: it can change anything you can, without asking." },
];

/** In a chat of OpenCode the rules he has there decide, and the box of Stolos is not around it. */
const MODES_THERE = [{ ...MODES[0]!, what: "Works on its own, by the rules you have in OpenCode." }, MODES[1]!];

const TRIGGER = "inline-flex h-8 min-w-0 items-center gap-1 rounded-control px-2 text-meta text-ink-2 transition-colors duration-(--press) hover:bg-track hover:text-ink aria-expanded:bg-track pointer-coarse:h-11";

function quotaPeak(c: ConnectionInfo): number | null {
  const meters = c.quota?.length ? c.quota : c.usage ?? [];
  if (!meters.length) return null;
  return Math.round(meters.reduce((max, m) => Math.max(max, m.percent), 0));
}

function Choice({ on, name, what, onPick }: { on: boolean; name: string; what: string; onPick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onPick} className={MENU_ITEM}>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{name}</span>
        <span className="block text-meta text-ink-2">{what}</span>
      </span>
      {on && <Check className="size-4 shrink-0 text-accent" aria-hidden="true" />}
    </button>
  );
}

const Label = ({ text }: { text: string }) => (
  <>
    <span className="truncate">{text}</span>
    <ChevronDown className="size-3.5 shrink-0 text-icon" aria-hidden="true" />
  </>
);

function fallbackSession(pending: PendingChoice | undefined, connections: ConnectionInfo[]): SessionRec | null {
  const ready = connections.filter((c) => c.state === "ready" && c.models.length > 0);
  const firstReady = ready.find((c) => {
    const peak = quotaPeak(c);
    return peak === null || peak < 95;
  }) ?? ready[0];
  const connection = pending?.connection ?? firstReady?.id;
  const model = pending?.model ?? firstReady?.models[0]?.id;
  const mode = pending?.mode ?? "auto";
  return {
    id: "",
    projectId: "",
    title: "",
    createdAt: 0,
    updatedAt: 0,
    status: "idle",
    turns: 0,
    connection,
    model,
    effort: pending?.effort,
    mode,
  };
}

type Wanted = Partial<Pick<SessionRec, "connection" | "model" | "effort" | "mode">>;

/** Stands still while he types. */
export const Pickers = memo(function Pickers({ session, running, options, connections, pending, onPending }: {
  session: SessionRec | null;
  running: boolean;
  options: ConfigOption[];
  connections: Connections;
  pending?: PendingChoice;
  onPending?: (next: PendingChoice) => void;
}) {
  const { actions, openSettings } = useUi();
  // What he just picked shows at once; the server is told in the order he picked. A pick it refuses goes back.
  const [wanted, setWanted] = useState<Wanted>({});
  const told = useRef<Promise<unknown>>(Promise.resolve());
  const picks = useRef(0);
  const latest = useRef<Record<string, number>>({});
  const tell = (shown: Wanted, send: () => Promise<unknown>) => {
    const pick = ++picks.current;
    for (const key of Object.keys(shown)) latest.current[key] = pick;
    setWanted((before) => ({ ...before, ...shown }));
    // Answered, the run says it itself; only what he has picked over since stays.
    told.current = told.current.then(send).finally(() => setWanted((now) => Object.fromEntries(Object.entries(now).filter(([key]) => latest.current[key] !== pick))));
  };
  // What waits for his next message is what he picked, so that is what shows.
  const effective = session ? { ...session, ...session.next } : fallbackSession(pending, connections.connections);
  const chosen = effective && { ...effective, ...wanted };
  const now = currentModel(connections.connections, chosen, options);
  const effort = currentEffort(chosen, options);
  const effortOption = options.find((o) => EFFORT_IDS.includes(o.id));
  const efforts = now.model ? now.model.efforts : effortOption?.options?.map((o) => o.value) ?? [];

  // A chat of his OpenCode works by the rules he has there, and goes on with a model from there.
  const there = session ? Boolean(session.inOpenCode) : chosen?.connection === "opencode";
  const modes = there ? MODES_THERE : MODES;
  const mode = modes.find((m) => m.id === chosen?.mode) ?? modes[0]!;
  const offered = there && session?.turns ? connections.connections.filter((c) => c.id === "opencode") : connections.connections;

  const chooseModel = (connection: ConnectionId, model: string, nextEffort?: string) => {
    if (!session) return onPending?.({ ...pending, connection, model, effort: nextEffort });
    tell({ connection, model, effort: nextEffort }, () => actions.pickModel(connection, model, nextEffort));
  };

  const chooseEffort = (nextEffort: string) => {
    if (now.connection) chooseModel(now.connection.id, now.id, nextEffort);
    else if (!session) onPending?.({ ...pending, effort: nextEffort });
    else if (effortOption) tell({ effort: nextEffort }, () => actions.pickOption(effortOption.id, nextEffort));
  };

  const chooseMode = (nextMode: string) => {
    if (session) tell({ mode: nextMode }, () => actions.pickOption("mode", nextMode));
    else onPending?.({ ...pending, mode: nextMode });
  };

  // The keys for thinking and mode. A key never gives the run the whole computer: that stays a pick in the menu.
  useEffect(() => {
    const step = (e: Event) => {
      if ((e as CustomEvent).detail === "mode") return chooseMode(mode.id === "auto" ? "ask" : "auto");
      if (efforts.length) chooseEffort(efforts[(efforts.indexOf(effort) + 1) % efforts.length]!);
    };
    window.addEventListener(CYCLE, step);
    return () => window.removeEventListener(CYCLE, step);
  });

  return (
    <div className="flex min-w-0 flex-1 items-center gap-0.5">
      <ModelPicker
        connections={offered}
        connection={now.connection?.id ?? null}
        model={now.id}
        name={now.name}
        effort={effort}
        efforts={efforts}
        working={running}
        triggerClass={TRIGGER}
        onOpen={() => void connections.load()}
        onPick={chooseModel}
        onEffort={chooseEffort}
        onConnect={openSettings}
      />
      <MemoryRing sessionId={session?.id ?? null} running={running} />
      <Menu id="mode-menu" label={"Mode: " + mode.name} triggerClass={TRIGGER + " shrink-0" + (mode.id === "full-access" ? " !text-warn" : "")} trigger={<Label text={mode.name} />}>
        {(close) => (
          <div className="w-72">
            {/* At the top, away from the button: the menu opens upward, so this line moves no choice. */}
            {running && <p className="px-2.5 py-1.5 text-xs text-ink-2">From your next message.</p>}
            {modes.map((m) => (
              <Choice key={m.id} name={m.name} what={m.what} on={m.id === mode.id} onPick={() => { close(); chooseMode(m.id); }} />
            ))}
          </div>
        )}
      </Menu>
    </div>
  );
});
