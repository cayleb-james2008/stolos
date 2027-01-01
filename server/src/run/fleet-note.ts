// What Fleet tells a run: the project's note, the open run page and his rules for that kind of work, asked for with every
// message he types. Fleet says each once per chat, so what it said is kept in the run's log and sent again when the engine
// lost it, with his own words.
import { askFleet, fleetHook } from "../fleet.ts";
import type { FleetEvent, SessionRec, ToolState } from "../types.ts";
import { vaultFolder } from "../vault-path.ts";
import type { Shared } from "./shared.ts";

const DID = 60; // tool calls told about

function vaultOf(shared: Shared): string | null {
  try {
    return vaultFolder(shared.store?.getVaultPath?.());
  } catch {
    return null;
  }
}

function logOf(shared: Shared, id: string): FleetEvent[] {
  try {
    return shared.events?.eventsFor?.(id) ?? [];
  } catch {
    return [];
  }
}

/** The tools of the latest turn and what the agent said last: what his next message is about. */
function sinceTurn(log: FleetEvent[]): { did: [string, string][]; got: string } {
  const did = new Map<string, [string, string]>();
  const said = new Map<string, string>();
  for (const { type, data } of log.slice(Math.max(0, log.findLastIndex((e) => e.type === "turn.started")))) {
    if (type === "message.delta" && data.role === "agent") said.set(String(data.messageId), (said.get(String(data.messageId)) ?? "") + String(data.text ?? ""));
    else if ((type === "tool.call" || type === "tool.update") && data.tool) {
      const tool = data.tool as ToolState;
      did.set(tool.toolCallId, [String(tool.name ?? tool.kind ?? "tool"), JSON.stringify([tool.rawInput, tool.diff?.path]).slice(0, 4000)]);
    }
  }
  return { did: [...did.values()].slice(-DID), got: ([...said.values()].findLast((text) => text.trim()) ?? "").slice(-6000) };
}

/** Ask about one message. Call it before the message is logged; null when there is no Fleet or nothing was typed. */
export function fleetNote(shared: Shared, rec: SessionRec, prompt: string): Promise<string> | null {
  const hook = prompt && !rec.practice?.bare ? fleetHook() : null;
  if (!hook) return null;
  // A practice run repeats a job for a machine, so its message is not his.
  const helper = Boolean(rec.practice);
  const cwd = shared.store?.getProject?.(rec.practice?.memoryOf ?? rec.projectId)?.path ?? process.cwd();
  const payload = { sessionID: rec.id, prompt, cwd, helper, ...(helper ? {} : sinceTurn(logOf(shared, rec.id))) };
  return askFleet(hook, "prompt", payload, vaultOf(shared)).then((say) => {
    try {
      // Not for a run he removed meanwhile.
      if (say && shared.store?.getSession?.(rec.id)) shared.events.emit(rec.id, "fleet.note", { text: say });
    } catch {
      // only the copy for later is lost, and a turn that never waits for this must not bring the app down
    }
    return say;
  });
}

/** Everything Fleet has said to this run, for an engine that may no longer have it. */
export const notesSaid = (log: FleetEvent[]): string => log.filter((e) => e.type === "fleet.note").map((e) => String(e.data.text)).join("\n\n");

/** After a handover or a summary: what was said, and his own words back. */
export async function fleetAgain(shared: Shared, sessionId: string): Promise<string> {
  const hook = fleetHook();
  if (!hook) return "";
  const words = await askFleet(hook, "cut", { sessionID: sessionId }, vaultOf(shared));
  return [notesSaid(logOf(shared, sessionId)), words].filter(Boolean).join("\n\n");
}
