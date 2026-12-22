// Three quiet pickers under the message box: model, effort and how much it may do without asking.
import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Menu, MENU_ITEM } from "@/components/ui/Menu";
import { useUi } from "@/app/ui";
import { currentEffort, currentModel, effortName, EFFORT_IDS, modelGroups } from "@/lib/models";
import type { Connections } from "@/app/useConnections";
import type { ConfigOption, SessionRec } from "@/lib/types";

const MODES = [
  { id: "auto", name: "Auto", what: "Works in the project on its own and asks before anything outside it." },
  { id: "ask", name: "Ask first", what: "Asks before each change and command." },
  { id: "full-access", name: "Whole computer", what: "No limits: it can change anything you can, without asking." },
];
export const MODEL_MENU = "model-menu";

const TRIGGER = "inline-flex h-8 min-w-0 items-center gap-1 rounded-control px-2 text-meta text-ink-2 transition-colors duration-(--press) hover:bg-track hover:text-ink aria-expanded:bg-track pointer-coarse:h-11";

function Choice({ on, name, what, onPick }: { on: boolean; name: string; what?: string; onPick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onPick} className={MENU_ITEM}>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{name}</span>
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

export function Pickers({ session, options, connections }: { session: SessionRec; options: ConfigOption[]; connections: Connections }) {
  const { actions, openSettings } = useUi();
  const [query, setQuery] = useState("");
  const now = currentModel(connections.connections, session, options);
  const effort = currentEffort(session, options);
  const effortOption = options.find((o) => EFFORT_IDS.includes(o.id));
  const efforts = now.model ? now.model.efforts : effortOption?.options?.map((o) => o.value) ?? [];
  const mode = MODES.find((m) => m.id === session.mode) ?? MODES[0];
  const groups = modelGroups(connections.connections, query);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-0.5">
      <Menu id={MODEL_MENU} label={"Model: " + (now.name || "none")} triggerClass={TRIGGER} onOpen={() => { setQuery(""); void connections.load(); }} trigger={<Label text={now.name || "Model"} />}>
        {(close) => (
          <div className="w-68">
            <input className="field sticky top-0 z-1 mb-1" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search models" aria-label="Search models" />
            {groups.map((c) => (
              <div key={c.id} role="group" aria-label={c.name} className="pt-2">
                <p className="px-2.5 py-1 text-xs text-ink-3">{c.name}</p>
                {c.state === "ready" ? (
                  c.models.map((m) => (
                    <Choice key={m.id} name={m.name} on={now.id === m.id && now.connection?.id === c.id} onPick={() => { close(); void actions.pickModel(c.id, m.id, m.efforts.includes(effort) ? effort : undefined); }} />
                  ))
                ) : (
                  <button type="button" className={MENU_ITEM + " text-accent"} onClick={() => { close(); openSettings(); }}>Connect</button>
                )}
              </div>
            ))}
            {!groups.some((c) => c.models.length || c.state !== "ready") && <p className="px-2.5 py-2 text-ink-2">No model matches.</p>}
          </div>
        )}
      </Menu>
      {efforts.length > 0 && (
        <Menu label={"Effort: " + (effort ? effortName(effort) : "default")} triggerClass={TRIGGER} trigger={<Label text={effort && effort !== "auto" ? effortName(effort) : "Effort"} />}>
          {(close) => efforts.map((e) => (
            <Choice key={e} name={effortName(e)} on={e === effort} onPick={() => {
              close();
              if (now.connection) void actions.pickModel(now.connection.id, now.id, e);
              else if (effortOption) void actions.pickOption(effortOption.id, e);
            }} />
          ))}
        </Menu>
      )}
      <Menu label={"Mode: " + mode.name} triggerClass={TRIGGER + (mode.id === "full-access" ? " !text-warn" : "")} trigger={<Label text={mode.name} />}>
        {(close) => (
          <div className="w-72">
            {MODES.map((m) => (
              <Choice key={m.id} name={m.name} what={m.what} on={m.id === mode.id} onPick={() => { close(); void actions.pickOption("mode", m.id); }} />
            ))}
          </div>
        )}
      </Menu>
    </div>
  );
}
