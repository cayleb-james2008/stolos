// Why the work in a chat that came to rest is not done. Each chat is read once after its last end. Stolos's list and the
// start screen in OpenCode both ask here.
import { lastCheck, unfinished, type Tick } from "./parse.ts"

const AT_ONCE = 6
/** So many of its newest messages are read for the last check. */
const STEPS = 15

type Read = { messages: (id: string, limit: number) => Promise<any[]>; page: (id: string) => Promise<Tick[]> }
/** In a few words, and "" when it is done. `now` is undefined while that is being read. */
type End = { now?: string; sure: Promise<string> }

export function createEnds(read: Read): (chat: any) => End {
  const known = new Map<string, End & { at: number }>()
  const waiting: Array<() => void> = []
  let under = 0

  async function look(chat: any): Promise<string> {
    if (under < AT_ONCE) under++
    else await new Promise<void>((go) => waiting.push(go))
    try {
      const [messages, ticks] = await Promise.all([read.messages(chat.id, STEPS), read.page(chat.id)])
      return unfinished(chat.outcome, lastCheck(messages), ticks)
    } catch {
      return "" // nothing is known against it
    } finally {
      const next = waiting.shift()
      if (next) next()
      else under--
    }
  }

  return (chat) => {
    const at = chat.time.idle, before = known.get(chat.id)
    if (before?.at === at) return before!
    const told = chat.outcome === "succeeded" ? undefined : unfinished(chat.outcome, null, [])
    const end: End & { at: number } = { at, now: told, sure: told === undefined ? look(chat) : Promise.resolve(told) }
    if (told === undefined) void end.sure.then((left) => (end.now = left))
    known.set(chat.id, end)
    return end
  }
}
