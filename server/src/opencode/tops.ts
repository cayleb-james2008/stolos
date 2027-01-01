// A helper in OpenCode has a chat of its own. This knows which of his chats each one works for, and who is at work there.
import type { OpenCodeService } from "./service.ts";

export class Tops {
  private service: OpenCodeService;
  private works: (id: string) => boolean;
  private tops = new Map<string, string>();
  private crews = new Map<string, Set<string>>();

  constructor(service: OpenCodeService, works: (id: string) => boolean) {
    this.service = service;
    this.works = works;
  }

  clear(): void {
    this.crews.clear();
  }

  /** The chat itself, or for a helper's the one it works for. */
  async of(id: string): Promise<string> {
    const known = this.tops.get(id);
    if (known) return known;
    const rec = (await this.service.call("GET", "session/" + id)).data;
    const top = rec.parentID ? await this.of(rec.parentID) : id;
    this.tops.set(id, top);
    return top;
  }

  /** A helper got to work or came to rest. */
  note(top: string, helper: string): void {
    const crew = this.crews.get(top) ?? new Set<string>();
    if (this.works(helper)) crew.add(helper);
    else crew.delete(helper);
    this.crews.set(top, crew);
  }
  busy(top: string): boolean {
    return Boolean(this.crews.get(top)?.size);
  }
  /** All who work for it, also a helper's own. */
  crew(top: string): string[] {
    return [...(this.crews.get(top) ?? [])];
  }
}
