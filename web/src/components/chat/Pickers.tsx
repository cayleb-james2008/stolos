// Three quiet pickers under the message box: provider-grouped model, effort and permission mode.
import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Menu, MENU_ITEM } from "@/components/ui/Menu";
import { useUi } from "@/app/ui";
import { currentEffort, currentModel, effortName, EFFORT_IDS, modelGroups } from "@/lib/models";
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
export const MODEL_MENU = "model-menu";

const TRIGGER = "inline-flex h-8 min-w-0 items-center gap-1 rounded-control px-2 text-meta text-ink-2 transition-colors duration-(--press) hover:bg-track hover:text-ink aria-expanded:bg-track pointer-coarse:h-11";

function quotaPeak(c: ConnectionInfo): number | null {
  const meters = c.quota?.length ? c.quota : c.usage ?? [];
  if (!meters.length) return null;
  return Math.round(meters.reduce((max, m) => Math.max(max, m.percent), 0));
}

function Choice({ on, name, what, free, onPick }: { on: boolean; name: string; what?: string; free?: boolean; onPick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onPick} className={MENU_ITEM}>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate">{name}</span>
          {free && <Badge tone="good" className="h-4.5 px-1.5">Free</Badge>}
        </span>
        {what && <span className="block text-meta text-ink-2">{what}</span>}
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

export function Pickers({ session, options, connections, pending, onPending }: {
  session: SessionRec | null;
  options: ConfigOption[];
  connections: Connections;
  pending?: PendingChoice;
  onPending?: (next: PendingChoice) => void;
}) {
  const { actions, openSettings } = useUi();
  const [query, setQuery] = useState("");
  const effective = session ?? fallbackSession(pending, connections.connections);
  const now = currentModel(connections.connections, effective, options);
  const effort = currentEffort(effective, options);
  const effortOption = options.find((o) => EFFORT_IDS.includes(o.id));
  const efforts = now.model ? now.model.efforts : effortOption?.options?.map((o) => o.value) ?? [];
  const mode = MODES.find((m) => m.id === effective?.mode) ?? MODES[0];
  const groups = modelGroups(connections.connections, query);

  const chooseModel = (connection: ConnectionId, model: string, nextEffort?: string) => {
    if (session) void actions.pickModel(connection, model, nextEffort);
    else onPending?.({ ...pending, connection, model, effort: nextEffort });
  };

  const chooseEffort = (nextEffort: string) => {
    if (session) {
      if (now.connection) void actions.pickModel(now.connection.id, now.id, nextEffort);
      else if (effortOption) void actions.pickOption(effortOption.id, nextEffort);
    } else {
      onPending?.({ ...pending, ...(now.connection ? { connection: now.connection.id, model: now.id } : {}), effort: nextEffort });
    }
  };

  const chooseMode = (nextMode: string) => {
    if (session) void actions.pickOption("mode", nextMode);
    else onPending?.({ ...pending, mode: nextMode });
  };

  return (
    <div className="flex min-w-0 flex-1 items-center gap-0.5">
      <Menu id={MODEL_MENU} label={"Model: " + (now.name || "none")} triggerClass={TRIGGER} onOpen={() => { setQuery(""); void connections.load(); }} trigger={<Label text={now.name || "Model"} />}>
        {(close) => (
          <div className="w-72">
            <div className="sticky -top-1 z-10 -mx-1 -mt-1 bg-surface px-1 pt-1 pb-1.5">
              <input className="field" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search models" aria-label="Search models" />
            </div>
            {groups.map((c) => {
              const peak = quotaPeak(c);
              return (
                <div key={c.id} role="group" aria-label={c.name} className="pt-2">
                  <div className="flex items-center justify-between gap-2 px-2.5 py-1">
                    <p className="truncate text-xs text-ink-3">{c.name}</p>
                    {peak !== null && (
                      <Badge tone={peak >= 90 ? "warn" : "quiet"} className="h-4.5 px-1.5">
                        {peak}%
                      </Badge>
                    )}
                  </div>
                  {c.state === "ready" ? (
                    c.models.map((m) => (
                      <Choice
                        key={m.id}
                        name={m.name}
                        free={m.free}
                        on={now.id === m.id && now.connection?.id === c.id}
                        onPick={() => { close(); chooseModel(c.id, m.id, m.efforts.includes(effort) ? effort : undefined); }}
                      />
                    ))
                  ) : (
                    <button type="button" className={MENU_ITEM + " text-accent"} onClick={() => { close(); openSettings(); }}>Connect</button>
                  )}
                </div>
              );
            })}
            {!groups.some((c) => c.models.length || c.state !== "ready") && <p className="px-2.5 py-2 text-ink-2">No model matches.</p>}
          </div>
        )}
      </Menu>
      {efforts.length > 0 && (
        <Menu label={"Effort: " + (effort ? effortName(effort) : "default")} triggerClass={TRIGGER} trigger={<Label text={effort && effort !== "auto" ? effortName(effort) : "Effort"} />}>
          {(close) => efforts.map((e) => (
            <Choice key={e} name={effortName(e)} on={e === effort} onPick={() => { close(); chooseEffort(e); }} />
          ))}
        </Menu>
      )}
      <Menu label={"Mode: " + mode.name} triggerClass={TRIGGER + (mode.id === "full-access" ? " !text-warn" : "")} trigger={<Label text={mode.name} />}>
        {(close) => (
          <div className="w-72">
            {MODES.map((m) => (
              <Choice key={m.id} name={m.name} what={m.what} on={m.id === mode.id} onPick={() => { close(); chooseMode(m.id); }} />
            ))}
          </div>
        )}
      </Menu>
    </div>
  );
}
