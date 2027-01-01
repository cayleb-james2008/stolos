// The newest messages of a chat: read whole once, after that only the last few again, for the pictures in them make them
// heavy. The pictures are kept beside them, and only of the chats he looked at last.
import { picturesIn, type Picture } from "./side.ts"

const WHOLE = 40
const AGAIN = 8
const CHATS = 5
const PICTURES = 12

/** A message without the pictures in it. */
function light(m: any): any {
  if (m?.type !== "assistant" || !Array.isArray(m.content)) return m
  const heavy = (part: any) => Array.isArray(part?.state?.content) && part.state.content.some((c: any) => c?.type === "file")
  if (!m.content.some(heavy)) return m
  return { ...m, content: m.content.map((part: any) => (heavy(part) ? { ...part, state: { ...part.state, content: part.state.content.map((c: any) => (c?.type === "file" ? { ...c, uri: "" } : c)) } } : part)) }
}

export type Recent = { messages: any[]; pictures: Picture[] }
export function createRecent(read: (id: string, limit: number) => Promise<any[]>) {
  const kept = new Map<string, Recent>()
  return {
    async of(id: string): Promise<Recent> {
      const had = kept.get(id)
      let now = await read(id, had ? AGAIN : WHOLE), before: any[] = [], seen: Picture[] = []
      if (had) {
        const at = had.messages.findIndex((m) => m.id === now.at(-1)?.id)
        if (at < 0) now = await read(id, WHOLE)
        else before = had.messages.slice(at + 1)
        const fresh = new Set(now.map((m) => m.id))
        seen = had.pictures.filter((p) => !fresh.has(p.key.split(":")[0]))
      }
      const next: Recent = { messages: [...now.map(light), ...before].slice(0, WHOLE), pictures: [...picturesIn(now), ...seen].slice(0, PICTURES) }
      kept.delete(id)
      kept.set(id, next)
      for (const old of [...kept.keys()].slice(0, -CHATS)) kept.delete(old)
      return next
    },
    has: (id: string): boolean => kept.has(id),
    /** The pictures of a chat, newest first. */
    pictures: (id: string): Picture[] => kept.get(id)?.pictures ?? [],
    forget: (id: string): void => void kept.delete(id),
  }
}