// What he said in a chat, and when its work ended. All of it is read once; after that only what is new among the newest
// messages, for the pictures in them make them heavy.
import { line } from "./parse"
import type { End, Said } from "./asked"

/** His newest messages in a chat. */
export const TOLD = 30
type Told = { said: Said[]; ends: End[] }

const said = (m: any): Said => ({ id: m.id, text: line(m.metadata?.displayText ?? m.text, 300), at: Number(m.time?.created) || 0 })
const end = (m: any): End => ({ at: Number(m.time?.created) || 0, outcome: String(m.outcome) })

export function createTold(get: (path: string) => Promise<any[]>) {
  const all = new Map<string, Told>()
  return {
    /** He went back in it, so some of it was never said. */
    forget: (id: string) => void all.delete(id),
    async of(id: string, recent: any[]): Promise<Told> {
      const known = all.get(id)
      let now: Told
      if (known) {
        const heard = new Set(known.said.map((s) => s.id)), last = known.ends[0]?.at ?? 0
        now = {
          said: [...recent.filter((m) => m.type === "user" && !heard.has(m.id)).map(said), ...known.said],
          ends: [...recent.filter((m) => m.type === "idle" && m.time?.created > last).map(end), ...known.ends],
        }
      } else {
        const kind = (type: string, limit: number) => get(`/api/session/${id}/message?type=${type}&order=desc&limit=${limit}`)
        const [words, ends] = await Promise.all([kind("user", TOLD), kind("idle", 2 * TOLD)])
        now = { said: words.map(said), ends: ends.map(end) }
      }
      all.set(id, now)
      return now
    },
  }
}