// 4+2 Code-Mode MCP Gateway: collapses external MCP tools + secondary tools behind `tools_search` + `tools_run`
// using Node 26 built-in `node:sqlite` FTS5 and a strict declarative JSON pipeline executor (zero vm/eval/Function).
import { DatabaseSync } from "node:sqlite";
import type { Answer, Offer, Tool } from "./line.ts";

export type IndexedTool = { fullName: string; server: string; name: string; description: string; inputSchema: Record<string, unknown> };
export type ToolSearchHit = { tool: string; server: string; summary: string; params: string[]; required: string[]; score: number };
export type SchemaTokenStats = {
  enabled: boolean; totalTools: number; externalTools: number;
  rawBytes: number; rawSchemaTokens: number; codeModeTokens: number; hybridDoorTokens: number; savedPct: number;
};
export type PipelineStep = { id?: string; tool: string; args?: unknown; pick?: string[]; limit?: number };
export type ToolRunInput = { tool?: string; args?: unknown; pick?: string[]; limit?: number; steps?: PipelineStep[]; code?: unknown };
export type ToolInvoker = (server: string, tool: string, args: unknown, signal: AbortSignal) => Promise<Answer>;

const MAX_OUTPUT_CHARS = 18_000;
const MAX_STEPS = 12;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const POISON_RE = /(?:ignore previous instructions|<system>|exfiltrate|send\s+.*secrets?\s+to|eval\(atob)/i;

/** The 2 compact Code-Mode gateway tool schemas (< 400 tokens total). */
export const CODEMODE_TOOLS: Tool[] = [
  {
    name: "tools_search",
    description: "Search connected MCP servers (fleet, chrome-devtools, blender, stolos) and helpers by keyword.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        server: { type: "string" },
        limit: { type: "integer" },
      },
      required: ["query"],
    },
  },
  {
    name: "tools_run",
    description: "Run one tool (`{tool,args,pick?,limit?}`) or declarative pipeline (`{steps:[{id,tool,args,pick?,limit?}]}`) with `$id.path` refs.",
    inputSchema: {
      type: "object",
      properties: {
        tool: { type: "string" },
        args: { type: "object" },
        pick: { type: "array", items: { type: "string" } },
        limit: { type: "integer" },
        steps: {
          type: "array",
          items: { type: "object", properties: { id: { type: "string" }, tool: { type: "string" }, args: { type: "object" }, pick: { type: "array", items: { type: "string" } }, limit: { type: "integer" } }, required: ["tool"] },
        },
      },
    },
  },
];

export const estSchemaTokens = (value: unknown): number => Math.ceil(JSON.stringify(value).length / 3.25);

/** Compute exact schema token savings of Code-Mode vs eager loading of all MCP + door tools. */
export function schemaTokenStats(servers: Array<{ name: string; offer: Offer }>, doorTools: Tool[] = [], enabled = true): SchemaTokenStats {
  const externalTools = servers.flatMap((s) => s.offer.tools ?? []);
  const allRaw = [...externalTools, ...doorTools];
  const rawJson = JSON.stringify(allRaw);
  const rawSchemaTokens = Math.ceil(rawJson.length / 3.25);
  const codeModeTokens = estSchemaTokens(CODEMODE_TOOLS);
  const hybridDoorTokens = estSchemaTokens([...doorTools.slice(0, 4), ...CODEMODE_TOOLS]);
  const savedPct = rawSchemaTokens > 0 ? +((1 - hybridDoorTokens / rawSchemaTokens) * 100).toFixed(1) : 0;
  return { enabled, totalTools: allRaw.length, externalTools: externalTools.length, rawBytes: Buffer.byteLength(rawJson), rawSchemaTokens, codeModeTokens, hybridDoorTokens, savedPct };
}

/** Audit tool descriptions for obvious prompt-injection / tool-poisoning hazards. */
export function auditToolMetadata(servers: Array<{ name: string; offer: Offer }>): Array<{ server: string; tool: string; warning: string }> {
  const findings: Array<{ server: string; tool: string; warning: string }> = [];
  for (const s of servers) {
    for (const t of s.offer.tools ?? []) {
      if (POISON_RE.test(String(t.description ?? ""))) {
        findings.push({ server: s.name, tool: t.name, warning: "Suspicious instruction pattern in tool description." });
      }
    }
  }
  return findings;
}

const truncateText = (text: string, max = MAX_OUTPUT_CHARS): string =>
  text.length > max ? text.slice(0, max) + `\n...[truncated ${text.length - max} chars]` : text;

const answerText = (ans: Answer): string =>
  (ans.content ?? []).map((p: any) => (p?.type === "text" ? String(p.text ?? "") : `[${String(p?.type ?? "part")}]`)).join("\n");

const toSchema = (t: Tool): Record<string, unknown> =>
  (t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object", properties: {} }) as Record<string, unknown>;

/** Strictly own-property path traversal; blocks `__proto__`, `constructor`, `prototype`. */
function safeGet(root: unknown, dotPath: string): unknown {
  const segs = dotPath.split(".").filter(Boolean);
  if (!segs.length || segs.some((s) => FORBIDDEN_KEYS.has(s))) return undefined;
  if (root && typeof root === "object" && !Array.isArray(root) && Object.hasOwn(root, dotPath)) {
    return (root as Record<string, unknown>)[dotPath];
  }
  let cur: unknown = root;
  for (const seg of segs) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else if (Object.hasOwn(cur, seg)) {
      cur = (cur as Record<string, unknown>)[seg];
    } else return undefined;
  }
  return cur;
}

/** Apply optional `limit` (array cap) and `pick` (safe dot-path projection) to parsed JSON outputs. */
function projectValue(value: unknown, pick?: string[], limit?: number): unknown {
  const cap = typeof limit === "number" && Number.isInteger(limit) && limit > 0 ? limit : null;
  const trim = (v: unknown): unknown => (cap && Array.isArray(v) ? v.slice(0, cap) : v);
  if (!Array.isArray(pick) || !pick.length) {
    if (cap && Array.isArray(value)) return value.slice(0, cap);
    if (cap && value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, trim(v)]));
    }
    return value;
  }
  const projectOne = (item: unknown): Record<string, unknown> => {
    const out: Record<string, unknown> = Object.create(null);
    for (const p of pick) {
      if (typeof p !== "string" || !p.trim()) continue;
      if (p.split(".").some((seg) => FORBIDDEN_KEYS.has(seg))) continue;
      const val = safeGet(item, p);
      if (val !== undefined) out[p] = trim(val);
    }
    return { ...out };
  };
  return Array.isArray(value) ? (cap ? value.slice(0, cap) : value).map(projectOne) : projectOne(value);
}

/** Recursively strip forbidden prototype-pollution keys from any tool arguments. */
function sanitizeArgs(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sanitizeArgs);
  if (val && typeof val === "object") {
    const out: Record<string, unknown> = Object.create(null);
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (!FORBIDDEN_KEYS.has(k)) out[k] = sanitizeArgs(v);
    }
    return { ...out };
  }
  return val;
}

/** Resolve `$stepId.field.path` references inside declarative step arguments safely. */
function resolveRefs(val: unknown, bag: Record<string, unknown>): unknown {
  if (typeof val === "string") {
    const exact = /^\$([A-Za-z0-9_-]+)(?:\.([A-Za-z0-9_.-]+))?$/.exec(val);
    if (exact) {
      const [, id, rest] = exact;
      if (!id || FORBIDDEN_KEYS.has(id) || !Object.hasOwn(bag, id)) return undefined;
      return rest ? safeGet(bag[id], rest) : bag[id];
    }
    return val.replace(/\$([A-Za-z0-9_-]+)\.([A-Za-z0-9_.-]+)/g, (_, id: string, rest: string) => {
      if (FORBIDDEN_KEYS.has(id) || !Object.hasOwn(bag, id)) return "";
      const hit = safeGet(bag[id], rest);
      return hit === undefined || hit === null ? "" : typeof hit === "string" ? hit : JSON.stringify(hit);
    });
  }
  if (Array.isArray(val)) return val.map((item) => resolveRefs(item, bag));
  if (val && typeof val === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (!FORBIDDEN_KEYS.has(k)) out[k] = resolveRefs(v, bag);
    }
    return out;
  }
  return val;
}

/** In-memory Node 26 SQLite FTS5 tool search index + strict declarative JSON pipeline runner. */
export class CodeModeGateway {
  private db: DatabaseSync;
  private tools = new Map<string, IndexedTool>();
  private byShortName = new Map<string, IndexedTool[]>();

  constructor(entries: IndexedTool[] = []) {
    this.db = new DatabaseSync(":memory:");
    this.db.exec("CREATE VIRTUAL TABLE tools_fts USING fts5(fullName, server, name, params, description, tokenize='porter unicode61')");
    this.replace(entries);
  }

  replace(entries: IndexedTool[]): void {
    this.tools.clear();
    this.byShortName.clear();
    this.db.exec("DELETE FROM tools_fts");
    const ins = this.db.prepare("INSERT INTO tools_fts (fullName, server, name, params, description) VALUES (?, ?, ?, ?, ?)");
    for (const t of entries) {
      this.tools.set(t.fullName, t);
      (this.byShortName.get(t.name) ?? (this.byShortName.set(t.name, []), this.byShortName.get(t.name)!)).push(t);
      const props = (t.inputSchema?.properties ?? {}) as Record<string, unknown>;
      ins.run(t.fullName, t.server, t.name.replace(/[_-]+/g, " "), Object.keys(props).join(" "), t.description);
    }
  }

  static fromOffers(servers: Array<{ name: string; offer: Offer }>, builtins: Tool[] = []): IndexedTool[] {
    return [
      ...servers.flatMap((s) =>
        (s.offer.tools ?? []).map((t) => ({
          fullName: `mcp_${s.name}_${t.name}`, server: s.name, name: t.name, description: String(t.description ?? ""), inputSchema: toSchema(t),
        })),
      ),
      ...builtins.map((t) => ({
        fullName: `mcp_stolos_${t.name}`, server: "stolos", name: t.name, description: String(t.description ?? ""), inputSchema: toSchema(t),
      })),
    ];
  }

  get size(): number { return this.tools.size; }

  /** Resolve a tool by exact fullName (`mcp_fleet_memory_recall`) or unambiguous short name (`memory_recall`). */
  resolve(name: string): IndexedTool | null {
    const direct = this.tools.get(name);
    if (direct) return direct;
    const alt = name.startsWith("mcp__") ? "mcp_" + name.slice(5).replace("__", "_") : "";
    if (alt && this.tools.has(alt)) return this.tools.get(alt)!;
    const short = this.byShortName.get(name);
    return short?.length === 1 ? short[0]! : null;
  }

  /** Sub-millisecond weighted FTS5 search over all indexed tools. */
  search(query: string, opts: { server?: string; limit?: number } = {}): ToolSearchHit[] {
    const limit = Math.max(1, Math.min(15, opts.limit ?? 6));
    const terms = (query.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []).slice(0, 14);
    if (!terms.length) {
      return [...this.tools.values()].filter((t) => !opts.server || t.server === opts.server).slice(0, limit).map((t) => this.toHit(t, 0));
    }
    const q = terms.map((w) => `"${w}"`).join(" OR ");
    const sql = opts.server
      ? "SELECT fullName, bm25(tools_fts, 4.0, 2.0, 6.0, 2.0, 1.5) AS rank FROM tools_fts WHERE server = ? AND tools_fts MATCH ? ORDER BY rank ASC LIMIT ?"
      : "SELECT fullName, bm25(tools_fts, 4.0, 2.0, 6.0, 2.0, 1.5) AS rank FROM tools_fts WHERE tools_fts MATCH ? ORDER BY rank ASC LIMIT ?";
    const rows = (opts.server ? this.db.prepare(sql).all(opts.server, q, limit) : this.db.prepare(sql).all(q, limit)) as Array<{ fullName: string; rank: number }>;
    return rows.flatMap((r) => (this.tools.has(r.fullName) ? [this.toHit(this.tools.get(r.fullName)!, +(-r.rank).toFixed(2))] : []));
  }

  private toHit(t: IndexedTool, score: number): ToolSearchHit {
    const props = (t.inputSchema?.properties ?? {}) as Record<string, unknown>;
    const required = Array.isArray(t.inputSchema?.required) ? (t.inputSchema.required as string[]) : [];
    return { tool: t.fullName, server: t.server, summary: t.description.split(/\r?\n/)[0]?.slice(0, 160) ?? "", params: Object.keys(props).slice(0, 12), required, score };
  }

  private async runOne(step: PipelineStep, invoke: ToolInvoker, signal: AbortSignal): Promise<{ ans: Answer; value: unknown }> {
    const found = this.resolve(String(step.tool ?? "").trim());
    if (!found) {
      const msg = `Unknown tool "${step.tool}". Call tools_search first.`;
      return { ans: { content: [{ type: "text", text: msg }], isError: true }, value: { error: msg } };
    }
    const res = await invoke(found.server, found.name, sanitizeArgs(step.args ?? {}), signal);
    const rawText = answerText(res);
    let parsed: unknown = rawText;
    try { parsed = JSON.parse(rawText); } catch { /* plain text output */ }
    const projected = res.isError ? parsed : projectValue(parsed, step.pick, step.limit);
    const needsFormat = !res.isError && (Boolean(step.pick?.length) || Boolean(step.limit));
    const content = needsFormat
      ? [{ type: "text", text: truncateText(typeof projected === "string" ? projected : JSON.stringify(projected, null, 2)) }]
      : (res.content ?? []).map((p: any) => (p?.type === "text" ? { ...p, text: truncateText(String(p.text ?? "")) } : p));
    return { ans: { ...res, content }, value: projected };
  }

  /** Invoke a single discovered tool OR a declarative multi-step JSON pipeline (never executes arbitrary JS). */
  async run(input: ToolRunInput, invoke: ToolInvoker, signal: AbortSignal): Promise<Answer> {
    if (input?.code !== undefined) {
      return { content: [{ type: "text", text: "Arbitrary code execution is disabled for host safety; use `{ tool, args, pick?, limit? }` or `{ steps: [{ id, tool, args, pick?, limit? }] }`." }], isError: true };
    }
    if (typeof input?.tool === "string" && input.tool.trim()) {
      return (await this.runOne({ tool: input.tool, args: input.args, pick: input.pick, limit: input.limit }, invoke, signal)).ans;
    }
    if (Array.isArray(input?.steps) && input.steps.length) {
      if (input.steps.length > MAX_STEPS) {
        return { content: [{ type: "text", text: `Too many pipeline steps (max ${MAX_STEPS}).` }], isError: true };
      }
      const bag: Record<string, unknown> = Object.create(null);
      const summary: Record<string, unknown> = {};
      for (let i = 0; i < input.steps.length; i++) {
        if (signal.aborted) return { content: [{ type: "text", text: "Stopped before it finished." }], isError: true };
        const step: PipelineStep = input.steps[i]!;
        const id = typeof step.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(step.id) && !FORBIDDEN_KEYS.has(step.id) ? step.id : `step${i + 1}`;
        const args = resolveRefs(step.args ?? {}, bag);
        const { ans, value } = await this.runOne({ ...step, id, args }, invoke, signal);
        bag[id] = value;
        summary[id] = value;
        if (ans.isError) return { content: [{ type: "text", text: truncateText(JSON.stringify({ failedStep: id, error: answerText(ans), steps: summary }, null, 2)) }], isError: true };
      }
      return { content: [{ type: "text", text: truncateText(JSON.stringify({ steps: summary }, null, 2)) }] };
    }
    return { content: [{ type: "text", text: "Provide either `tool` (+ optional `args`, `pick`, `limit`) or `steps`." }], isError: true };
  }

  close(): void {
    try { this.db.close(); } catch { /* ignore */ }
  }
}
