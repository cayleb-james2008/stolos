// What he said in his chats in OpenCode, so that a search finds them by it. It is read when he searches, and again only for
// a chat in which something has happened since.
import { searchSnippet, flattenSearchText } from "../../../shared/search-text.ts";
import type { RunSearchResult } from "../run-search.ts";
import type { SessionRec } from "../types.ts";
import type { OpenCodeService } from "./service.ts";

const AT_ONCE = 8;
/** His newest messages in each chat. */
const MOST = 100;
const LONG = 20_000;
/** So many places of one chat are shown. */
const EACH = 3;

type Said = { text: string; at: number };

export class Words {
  private service: OpenCodeService;
  private known = new Map<string, { upTo: number; said: Said[] }>();
  private firsts = new Map<string, string>();

  constructor(service: OpenCodeService) {
    this.service = service;
  }

  /** As `first` has read it. */
  begun = (id: string): string => this.firsts.get(id) ?? "";

  /** What he said first: the name of a chat that has none yet. */
  async first(id: string): Promise<string> {
    const known = this.firsts.get(id);
    if (known) return known;
    const [m] = (await this.service.call("GET", "session/" + id + "/message?type=user&order=asc&limit=1")).data;
    const text = String(m?.metadata?.displayText ?? m?.text ?? "");
    if (text) this.firsts.set(id, text.slice(0, 200));
    return text;
  }

  private async said(chat: SessionRec): Promise<Said[]> {
    const known = this.known.get(chat.id);
    if (known?.upTo === chat.updatedAt) return known.said;
    const messages: any[] = (await this.service.call("GET", "session/" + chat.id + "/message?type=user&order=desc&limit=" + MOST)).data;
    const said = messages.map((m) => ({ text: flattenSearchText(String(m.metadata?.displayText ?? m.text ?? "").slice(0, LONG)), at: Number(m.time?.created) || 0 }));
    this.known.set(chat.id, { upTo: chat.updatedAt, said });
    return said;
  }

  async find(query: string, chats: SessionRec[], limit: number): Promise<RunSearchResult[]> {
    const needle = query.toLowerCase(), found: RunSearchResult[] = [];
    for (let i = 0; i < chats.length && found.length < limit; i += AT_ONCE) {
      const some = chats.slice(i, i + AT_ONCE);
      const all = await Promise.all(some.map((chat) => this.said(chat).catch(() => [])));
      some.forEach((chat, nth) => {
        const hits = all[nth]!.map((s) => ({ at: s.at, snippet: searchSnippet(s.text, needle) })).filter((h) => h.snippet).slice(0, EACH);
        hits.forEach((h, n) => found.push({ sessionId: chat.id, projectId: chat.projectId, sessionTitle: chat.title, seq: n + 1, kind: "You", snippet: h.snippet!, at: h.at }));
      });
    }
    return found.slice(0, limit);
  }
}
