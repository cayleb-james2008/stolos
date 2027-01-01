// Which engine a connection runs on, and which one a new run starts with.
import type { ConnectionInfo, Id } from './connections.ts';
import type { EngineKind } from './types.ts';

export function engineForConnection(connection?: string): EngineKind {
  if (connection === 'claude' || connection === 'opencode' || connection === 'codex' || connection === 'pi' || connection === 'gemini') {
    return connection;
  }
  return 'fx';
}

/** Pick default connection+model, skipping >= 95%-exhausted plans when another ready connection is available. */
export function pickDefaultModel(list: ConnectionInfo[]): { connection: Id; model: string } | null {
  const ready = list.filter((c) => c.state === 'ready' && c.models.length > 0);
  if (!ready.length) return null;
  const chosen = ready.find((c) => {
    const meters = c.quota?.length ? c.quota : c.usage ?? [];
    return !meters.some((m) => m.percent >= 95);
  }) ?? ready[0]!;
  return { connection: chosen.id, model: chosen.models[0]!.id };
}
