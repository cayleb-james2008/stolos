// What he said in his chats in OpenCode, so that a search finds them by it. It is read when he searches, and again only for
// a chat in which something has happened since.
import { firstText } from "../../../opencode/gui/names.ts";
import { flattenSearchText, searcher } from "../../../shared/search-text.ts";
import { wordForWord, type RunSearchResult } from "../run-search.ts";
import type { SessionRec } from "../types.ts";
import type { OpenCodeService } from "./service.ts";

const AT_ONCE = 8;
/** His newest messages in each chat. */
const MOST = 100;
const LONG = 20_000;
/** So many places of one chat are shown. */
const EACH = 3;

type Said = { id: string; text: string; at: number };

export class Words {
  private service: OpenCodeService;
  private known = new Map<string, { upTo: number; said: Said[] }>();
  private firsts = new Map<string, string>();

  constructor(service: OpenCodeService) {
    this.service = service;
  }

  /** As `first` has read it. */
  begun = (id: string): string => this.firsts.get(id) ?? "";

  /** What he said first: the name of a chat that has none yet, or only the beginning of a command. */
  async first(id: string): Promise<string> {
    const known = this.firsts.get(id);
    if (known) return known;
    const read = async (which: string) => firstText((await this.service.call("GET", "session/" + id + "/message?order=asc&limit=" + which)).data);
    const text = (await read("3")) || (await read("1&type=user"));
    if (text) this.firsts.set(id, text.slice(0, 400));
    return text;
  }

  private async said(chat: SessionRec): Promise<Said[]> {
    const known = this.known.get(chat.id);
    if (known?.upTo === chat.updatedAt) return known.said;
    const messages: any[] = (await this.service.call("GET", "session/" + chat.id + "/message?type=user&order=desc&limit=" + MOST)).data;
    const said = messages.map((m) => ({ id: String(m.id), text: flattenSearchText(String(m.metadata?.displayText ?? m.text ?? "").slice(0, LONG)), at: Number(m.time?.created) || 0 }));
    this.known.set(chat.id, { upTo: chat.updatedAt, said });
    return said;
  }

  async find(query: string, chats: SessionRec[], limit: number): Promise<RunSearchResult[]> {
    const search = searcher(query), found: RunSearchResult[] = [];
    for (let i = 0; i < chats.length && found.filter((f) => !f.apart).length < limit; i += AT_ONCE) {
      const some = chats.slice(i, i + AT_ONCE);
      const all = await Promise.all(some.map((chat) => this.said(chat).catch(() => [])));
      some.forEach((chat, nth) => {
        const hits = all[nth]!.flatMap((s) => { const hit = search(s.text); return hit ? [{ ...hit, at: s.at, message: s.id }] : []; });
        // Where he said it word for word, the places that only have the same words say nothing more.
        const exact = hits.filter((h) => !h.apart);
        (exact.length ? exact : hits).slice(0, EACH).forEach((h, n) => found.push({ sessionId: chat.id, projectId: chat.projectId, sessionTitle: chat.title, seq: n + 1, kind: "You", ...h }));
      });
    }
    return wordForWord(found).slice(0, limit);
  }
}
