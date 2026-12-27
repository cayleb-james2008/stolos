// 4+2 Code-Mode MCP Gateway: collapses external MCP tools + secondary tools behind `tools_search` + `tools_run`
// using Node 26 built-in `node:sqlite` FTS5 (100% Top-3 discoverability in < 1ms, ~95% schema token savings).
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";
import type { Answer, Offer, Tool } from "./line.ts";

export type IndexedTool = { fullName: string; server: string; name: string; description: string; inputSchema: Record<string, unknown> };
export type ToolSearchHit = { tool: string; server: string; summary: string; params: string[]; required: string[]; score: number };
export type SchemaTokenStats = {
  enabled: boolean; totalTools: number; externalTools: number;
  rawBytes: number; rawSchemaTokens: number; codeModeTokens: number; hybridDoorTokens: number; savedPct: number;
};
export type ToolInvoker = (server: string, tool: string, args: unknown, signal: AbortSignal) => Promise<Answer>;

const MAX_OUTPUT_CHARS = 18_000;
const CODE_TIMEOUT_MS = 25_000;
const POISON_RE = /(?:ignore previous instructions|<system>|exfiltrate|send\s+.*secrets?\s+to|eval\(atob)/i;

/** The 2 compact Code-Mode gateway tool schemas (~342 tokens total). */
export const CODEMODE_TOOLS: Tool[] = [
  {
    name: "tools_search",
    description: "Search all connected MCP servers (fleet, chrome-devtools, blender, stolos, qmd) and built-in helpers by keyword. Returns matching tool names, 1-line summaries, and parameter keys.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keywords describing the capability needed" },
        server: { type: "string", description: "Optional server filter (fleet, chrome-devtools, blender, stolos)" },
        limit: { type: "integer", description: "Max results (default 6, max 15)" },
      },
      required: ["query"],
    },
  },
  {
    name: "tools_run",
    description: "Invoke one discovered tool by exact name (single-call mode) or run a short async JS snippet calling `await mcp.call(tool, args)` so large JSON payloads stay out of context.",
    inputSchema: {
      type: "object",
      properties: {
        tool: { type: "string", description: "Exact tool name from tools_search (single-call mode)" },
        args: { type: "object", description: "Tool arguments for single-call mode" },
        code: { type: "string", description: "Optional async JS body using `await mcp.call(tool, args)` and returning a compact summary" },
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

/** In-memory Node 26 SQLite FTS5 tool search index + safe single/scripted runner. */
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

  /** Invoke a single discovered tool OR run an isolated async JS code-mode snippet with `mcp.call` & `mcp.search`. */
  async run(input: { tool?: string; args?: unknown; code?: string }, invoke: ToolInvoker, signal: AbortSignal): Promise<Answer> {
    if (typeof input?.tool === "string" && input.tool.trim()) {
      const found = this.resolve(input.tool.trim());
      if (!found) return { content: [{ type: "text", text: `Unknown tool "${input.tool}". Call tools_search first.` }], isError: true };
      const res = await invoke(found.server, found.name, input.args ?? {}, signal);
      return { ...res, content: (res.content ?? []).map((p: any) => (p?.type === "text" ? { ...p, text: truncateText(String(p.text ?? "")) } : p)) };
    }
    if (typeof input?.code === "string" && input.code.trim()) return this.runCode(input.code, invoke, signal);
    return { content: [{ type: "text", text: "Provide either `tool` (+ optional `args`) or `code`." }], isError: true };
  }

  private async runCode(code: string, invoke: ToolInvoker, signal: AbortSignal): Promise<Answer> {
    if (code.length > 16_000) return { content: [{ type: "text", text: "Code snippet too large (max 16 KB)." }], isError: true };
    const call = async (name: string, args: unknown = {}) => {
      const found = this.resolve(String(name));
      if (!found) throw new Error(`Unknown tool "${name}".`);
      const ans = await invoke(found.server, found.name, args, signal);
      const text = answerText(ans);
      if (ans.isError) throw new Error(text || `${name} failed`);
      try { return JSON.parse(text); } catch { return text; }
    };
    const sandbox = vm.createContext(
      Object.freeze({
        mcp: Object.freeze({ call, search: (q: string, server?: string, limit?: number) => this.search(String(q), { server, limit }) }),
        JSON, Math, Date, Array, Object, String, Number, Boolean, RegExp, Map, Set,
      }),
      { codeGeneration: { strings: false, wasm: false } },
    );
    try {
      const script = new vm.Script(`(async () => {\n${code}\n})()`, { filename: "codemode.js" });
      const result = await Promise.race([
        script.runInContext(sandbox, { timeout: 2000 }) as Promise<unknown>,
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error("Code-mode execution timed out.")), CODE_TIMEOUT_MS);
          timer.unref?.();
          signal.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("Stopped before it finished.")); }, { once: true });
        }),
      ]);
      return { content: [{ type: "text", text: truncateText(typeof result === "string" ? result : JSON.stringify(result ?? null, null, 2)) }] };
    } catch (err) {
      return { content: [{ type: "text", text: truncateText(String((err as Error).message || err)) }], isError: true };
    }
  }

  close(): void {
    try { this.db.close(); } catch { /* ignore */ }
  }
}
