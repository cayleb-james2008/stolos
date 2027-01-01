// Why the work in a chat that came to rest is not done. Each chat is read once after its last end. Stolos's list and the
// start screen in OpenCode both ask here.
import { checksIn, failing, restsIn, type Ran } from "./checks.ts"
import { newestRequest, noesIn, unfinished, type Tick } from "./parse.ts"

const AT_ONCE = 6
/** So many of its newest messages are read for the checks it ran. */
const STEPS = 40

type Read = { messages: (id: string, limit: number) => Promise<any[]>; page: (id: string) => Promise<Tick[]> }
/** In a few words, and "" when it is done. `now` is undefined while that is being read. `no`: he said no to a step of it. */
type End = { now?: string; no?: boolean; sure: Promise<string> }

export function createEnds(read: Read): (chat: any) => End {
  const known = new Map<string, End & { at: number }>()
  /** The checks of each chat that failed when it was last read: they count further back than is read again. */
  const fails = new Map<string, Ran[]>()
  const waiting: Array<() => void> = []
  let under = 0

  async function look(chat: any, end: End): Promise<string> {
    if (under < AT_ONCE) under++
    else await new Promise<void>((go) => waiting.push(go))
    try {
      const [messages, ticks] = await Promise.all([read.messages(chat.id, STEPS), read.page(chat.id)])
      const from = Number(messages.at(-1)?.time?.created) || 0, before = (fails.get(chat.id) ?? []).filter((c) => c.at < from)
      const now = failing([...checksIn(messages), ...before], [...restsIn(messages), ...before])
      fails.set(chat.id, now)
      end.no = noesIn(newestRequest(messages)).length > 0
      return unfinished(chat.outcome, now.length > 0, ticks)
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
    const told = chat.outcome === "succeeded" ? undefined : unfinished(chat.outcome, false, [])
    const end: End & { at: number } = { at, now: told, sure: Promise.resolve(told ?? "") }
    if (told === undefined) void (end.sure = look(chat, end)).then((left) => (end.now = left))
    known.set(chat.id, end)
    return end
  }
}