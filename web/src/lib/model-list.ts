// What the model picker lists: his favourites, what he used last, then each service he is signed in to.
import type { ConnectionId, ConnectionInfo } from "./types.ts";

export type Row = { key: string; connection: ConnectionId; id: string; name: string; note: string; efforts: string[] };
export type Group = { title: string; note: string; rows: Row[] };

const RECENT_SHOWN = 4;
const RECENT_KEPT = 8;

export const modelKey = (connection: string, id: string): string => connection + "/" + id;

/** A plan this far used is worth a word beside the service's name. */
function used(c: ConnectionInfo): string {
  const meters = c.quota?.length ? c.quota : c.usage ?? [];
  const peak = Math.round(meters.reduce((max, m) => Math.max(max, m.percent), 0));
  return peak >= 80 ? peak + "% used" : "";
}

/** "Nemotron Free · OpenCode" beside the mark "Free" says it twice. */
const saidOnce = (name: string): string => name.replace(/[ -]\(?free\)?(?=\s*(·|$))/i, "");

/** Every word he typed has to be in the model's name, its id or its service. A model is listed once. */
export function modelList(connections: ConnectionInfo[], query: string, favourites: string[], recent: string[]): Group[] {
  const ready = connections.filter((c) => c.state === "ready" && c.models.length > 0);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const all = new Map<string, { row: Row; service: string }>();
  for (const c of ready) {
    for (const m of c.models) {
      const hay = (m.name + " " + m.id + " " + c.name).toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      const key = modelKey(c.id, m.id);
      all.set(key, { service: c.name, row: { key, connection: c.id, id: m.id, name: m.name, note: m.free ? "Free" : "", efforts: m.efforts } });
    }
  }
  const taken = new Set<string>();
  const pick = (keys: string[], most: number): Row[] => {
    const rows: Row[] = [];
    for (const key of keys) {
      const found = all.get(key);
      if (!found || taken.has(key) || rows.length >= most) continue;
      taken.add(key);
      rows.push({ ...found.row, note: found.service });
    }
    return rows;
  };
  const groups: Group[] = [
    { title: "Favourites", note: "", rows: pick(favourites, Infinity) },
    { title: "Recent", note: "", rows: pick(recent, RECENT_SHOWN) },
    ...ready.map((c) => ({ title: c.name, note: used(c), rows: [...all.values()].filter((v) => v.row.connection === c.id && !taken.has(v.row.key)).map(({ row }) => (row.note ? { ...row, name: saidOnce(row.name) } : row)) })),
  ];
  return groups.filter((g) => g.rows.length > 0);
}

export const remember = (recent: string[], key: string): string[] => [key, ...recent.filter((k) => k !== key)].slice(0, RECENT_KEPT);

/** The next thinking level left or right of the one marked, stopping at the ends. */
export function stepEffort(efforts: string[], current: string, by: 1 | -1): string {
  const at = efforts.indexOf(current);
  if (at < 0) return efforts[by > 0 ? 0 : efforts.length - 1] ?? "";
  return efforts[Math.max(0, Math.min(efforts.length - 1, at + by))]!;
}
