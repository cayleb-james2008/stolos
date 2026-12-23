// Every field of every piece, checked by hand. What is malformed inside a list is left out.
import type { AnyPiece, Cell, Field } from "./pieces-types.ts";

type Bag = Record<string, unknown>;

const bag = (v: unknown): Bag | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Bag) : null);
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);

function str(v: unknown, max = 120): string | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  return !s ? undefined : s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\s*-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?\s*$/.test(v) ? Number(v.replace(/,/g, "")) : NaN;
  return Number.isFinite(n) && Math.abs(n) <= 1e15 ? n : null;
}

/** The entries of a list that can be read, none of them empty. */
function each<T>(v: unknown, max: number, read: (entry: Bag, i: number) => T | null, plain?: (s: string) => T): T[] {
  const out: T[] = [];
  list(v, max).forEach((raw, i) => {
    const entry = bag(raw);
    const text = plain && str(raw);
    const got = entry ? read(entry, i) : text ? plain!(text) : null;
    if (got) out.push(got);
  });
  return out;
}

const strings = (v: unknown, max: number, len = 160): string[] => list(v, max).flatMap((s) => str(s, len) ?? []);
const opt = <K extends string, V>(key: K, v: V | undefined) => (v === undefined ? {} : ({ [key]: v } as Record<K, V>));

function field(f: Bag): Field | null {
  const label = str(f.label, 80) ?? str(f.name, 80);
  if (!label) return null;
  const options = strings(f.options, 20, 80);
  let type = (["text", "number", "choice", "yesno"] as const).find((t) => t === f.type) ?? "text";
  if (type === "choice" && !options.length) type = "text";
  const value = typeof f.value === "boolean" ? (f.value ? "yes" : "no") : str(f.value, 400);
  return { name: str(f.name, 80) ?? label, label, type, options, ...opt("value", value) };
}

const readers: Record<string, (p: Bag) => AnyPiece | null> = {
  stats: (p) => {
    const items = each(p.items, 6, (s) => {
      const label = str(s.label, 60);
      const value = str(s.value, 24);
      return label && value ? { label, value, ...opt("was", str(s.was, 24)) } : null;
    });
    return items.length ? { piece: "stats", items, ...opt("title", str(p.title)) } : null;
  },
  chart: (p) => {
    const kind = (["bar", "line", "area", "donut"] as const).find((k) => k === p.kind) ?? "bar";
    const labels = list(p.labels, 60).map((l, i) => str(l, 60) ?? String(i + 1));
    const series = each(p.series, 6, (s, i) => {
      const values = list(s.values, labels.length).map(num);
      return values.some((v) => v !== null) ? { name: str(s.name, 40) ?? "Series " + (i + 1), values } : null;
    });
    if (!labels.length || !series.length) return null;
    return { piece: "chart", kind, title: str(p.title) ?? "Chart", labels, series, ...opt("unit", str(p.unit, 12)), ...opt("focus", str(p.focus, 60)) };
  },
  table: (p) => {
    const columns = list(p.columns, 12).map((c) => str(c, 60) ?? "");
    const all = Array.isArray(p.rows) ? p.rows : [];
    const rows = all.slice(0, 500).filter(Array.isArray).map((r: unknown[]) =>
      columns.map((_, i): Cell => (typeof r[i] === "number" && Number.isFinite(r[i]) ? (r[i] as number) : typeof r[i] === "boolean" ? (r[i] ? "yes" : "no") : str(r[i], 200) ?? "")),
    );
    return columns.length && rows.length ? { piece: "table", columns, rows, ...opt("title", str(p.title)), ...opt("left", all.length > 500 ? all.length - 500 : undefined) } : null;
  },
  choices: (p) => {
    const options = each(p.options, 8, (o) => {
      const title = str(o.title);
      return title ? { title, ...opt("text", str(o.text, 300)), ...(o.pick === true ? { pick: true } : {}) } : null;
    }, (title) => ({ title }));
    return options.length ? { piece: "choices", question: str(p.question, 200) ?? "Choose one", options, ...(p.many === true ? { many: true } : {}) } : null;
  },
  form: (p) => {
    const fields = each(p.fields, 12, field);
    return fields.length ? { piece: "form", title: str(p.title) ?? "Your answer", fields, send: str(p.send, 30) ?? "Send" } : null;
  },
  flow: (p) => {
    const seen = new Set<string>();
    const nodes = each(p.nodes, 14, (n) => {
      const id = str(n.id, 60) ?? str(n.label, 60);
      if (!id || seen.has(id)) return null;
      seen.add(id);
      return { id, label: str(n.label, 60) ?? id, ...opt("note", str(n.note, 100)) };
    });
    const edges = each(p.edges, 30, (e) => {
      const from = str(e.from, 60);
      const to = str(e.to, 60);
      return from && to && from !== to && seen.has(from) && seen.has(to) ? { from, to, ...opt("label", str(e.label, 30)) } : null;
    });
    return nodes.length ? { piece: "flow", nodes, edges, ...opt("title", str(p.title)) } : null;
  },
  steps: (p) => {
    const items = each(p.items, 20, (s) => {
      const title = str(s.title);
      const state = (["done", "now", "later"] as const).find((x) => x === s.state) ?? "later";
      return title ? { title, state, ...opt("text", str(s.text, 300)) } : null;
    }, (title) => ({ title, state: "later" as const }));
    return items.length ? { piece: "steps", items, ...opt("title", str(p.title)) } : null;
  },
  compare: (p) => {
    const columns = each(p.columns, 3, (c) => {
      const title = str(c.title, 60);
      return title ? { title, good: strings(c.good, 8), bad: strings(c.bad, 8), ...(c.pick === true ? { pick: true } : {}) } : null;
    });
    return columns.length ? { piece: "compare", columns, ...opt("title", str(p.title)) } : null;
  },
  images: (p) => {
    const all = Array.isArray(p.items) ? p.items : [];
    const read = (s: Bag) => {
      const path = str(s.path, 500);
      return path ? { path, ...opt("caption", str(s.caption, 160)) } : null;
    };
    const items = each(all.slice(0, 200), 200, read, (path) => ({ path }));
    const tail = all.slice(200).filter((raw) => Boolean(bag(raw) ? read(bag(raw)!) : str(raw))).length;
    return items.length ? { piece: "images", items, ...opt("title", str(p.title)), ...opt("left", tail || undefined) } : null;
  },
  page: (p) => {
    const path = str(p.path, 500);
    const height = Math.min(900, Math.max(120, num(p.height) ?? 420));
    return path ? { piece: "page", path, height, ...opt("title", str(p.title)) } : null;
  },
};

export function readOne(value: unknown): AnyPiece | null {
  const p = bag(value);
  const name = p && typeof p.piece === "string" ? p.piece : "";
  return p && Object.hasOwn(readers, name) ? readers[name](p) : null;
}
