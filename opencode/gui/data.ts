// Keeps what the screens show, from OpenCode's own server. Looks again only after a server event or a
// change of screen, never more than once every two seconds, and not at all while neither shows.
import { askedFor, type Asked, type End, type Said } from "./asked"
import { checksIn, lastCheck, stillFailing, type Check, type Ran } from "./checks"
import { createEnds } from "./ends"
import { changedLines, doing, headline, LEFT_MS, line, newestRequest, noesIn, noLines, ticksFromMessages, ticksFromRunPage, withRuns, type Home, type Noes, type Row, type Run, type Tick } from "./parse"
import { createTold, TOLD } from "./told"
import { STANDS } from "./words"

export type Helper = { id: string; title: string; since: number; doing: string }
/** A file that is to change, and the lines that would. */
type Wish = { file: string; lines: string[] }
/** `page`: the ticks are the boxes of its run page, else the steps its agent wrote down. `more`: he asked for more than is listed.
 *  `fails`: checks that still fail, beside the last one. `last`: the first message of the newest answer, which is how the app
 *  calls all of it. */
export type Chat = { ticks: Tick[]; page: boolean; asked: Asked[]; more: boolean; helpers: Helper[]; check: Check | null; fails: Check[]; noes: Noes[]; wants: Wish[]; works: boolean; last: string }

const GAP_MS = 2000
const NO_NAME = "Untitled session"
/** Stolos's own runs give no sign here, so it is asked this often, in seconds, while the start screen shows. */
const ASK_S = 15
/** So long after he opened it a chat counts as seen, in seconds. */
const SEEN_S = 1
/** So many lines of a change are shown. */
const WISH_LINES = 12
const EVENTS = ["session.execution.", "session.created", "session.deleted", "session.renamed", "session.viewed",
  "session.tool.called", "session.tool.success", "session.tool.failed", "session.shell.", "session.revert.", "permission.", "form."]

export function createData(ctx: any) {
  const Server = ctx.GetService("Server")
  const App = ctx.GetService("App")
  const changed = ctx.CreateSignal()
  const chats = new Map<string, Chat>()
  let home: Home = { working: [], waiting: [], left: [], done: [] }
  let stolos: { there: boolean; runs: Run[] } = { there: false, runs: [] }
  let stamp = ""
  let pending = false
  let running = false
  let last = 0
  let ticking = false
  // Chats that had an event since they were last read. A chat's messages are read again only then.
  const dirty = new Set<string>()
  const lines = new Map<string, string>() // helper id -> what it is doing
  const wanted = new Set<string>() // chats a view asked for that have not been read yet
  const begun = new Map<string, string>() // what was said first in a chat that has no name yet

  async function get(path: string): Promise<any> {
    const res = await Server.RequestAsync("GET", path)
    if (!res.ok) throw new Error(`${path.split("?")[0]} answered ${res.status}`)
    return res.json?.data
  }
  const messages = (id: string, limit: number): Promise<any[]> => get(`/api/session/${id}/message?limit=${limit}&order=desc`)
  const ends = createEnds({ messages, page: runPage })
  const told = createTold(get)
  /** What is known of each chat's requests; how the newest one stands changes without a word in it. */
  const heard = new Map<string, { said: Said[]; ends: End[]; noes: number[]; lines: Noes[]; checks: Ran[] }>()

  async function doingNow(id: string): Promise<string> {
    if (dirty.delete(id) || !lines.has(id)) lines.set(id, doing(await messages(id, 3)))
    return lines.get(id)!
  }

  /** A chat has no name until its model has given it one, and may never get one. Then it goes by its first words. */
  async function nameOf(chat: any): Promise<string> {
    if (typeof chat?.title === "string" && chat.title) return chat.title
    if (!chat?.id) return NO_NAME
    if (!begun.get(chat.id)) {
      const first = (await get(`/api/session/${chat.id}/message?type=user&order=asc&limit=1`))?.[0]
      begun.set(chat.id, line(headline(String(first?.metadata?.displayText ?? first?.text ?? "")), 80))
    }
    return begun.get(chat.id) || NO_NAME
  }

  /** The chat on screen, if a chat or the home screen is showing at all. */
  function screen(): { visible: boolean; sessionId?: string } {
    const route = App.Route()
    return { visible: route.kind !== "settings", sessionId: route.sessionId }
  }

  type Asks = { why: string; wants: Wish[] }
  async function asksYou(id: string): Promise<Asks> {
    const [asked, forms] = await Promise.all([get(`/api/session/${id}/permission`), get(`/api/session/${id}/form`)])
    const files = (asked ?? []).flatMap((a: any) => a.metadata?.files ?? []).filter((f: any) => f?.file && typeof f.patch === "string")
    return { why: asked?.length ? "needs your OK" : forms?.length ? "asked you a question" : "", wants: files.map((f: any) => ({ file: f.file, lines: changedLines(f.patch, WISH_LINES) })) }
  }

  async function load() {
    const [active, list] = await Promise.all([get("/api/session/active"), get("/api/session?parentID=null&limit=100&order=desc")])
    const known = new Map<string, any>(list.map((s: any) => [s.id, s]))
    const session = async (id: string) => {
      if (!known.has(id)) known.set(id, await get(`/api/session/${id}`))
      return known.get(id)
    }
    const rootOf = async (id: string) => {
      let at = await session(id)
      while (at?.parentID) at = await session(at.parentID)
      return at
    }

    const working = new Map<string, Row>()
    const waiting = new Map<string, Row>()
    const busy = Object.keys(active ?? {})
    const asking = new Map<string, Asks>()
    for (const id of busy) {
      const root = await rootOf(id)
      const asks = await asksYou(id), why = asks.why
      const row: Row = { id: why ? id : root.id, title: await nameOf(root), at: (await session(id)).time.created, note: why, ...(why && id !== root.id ? { root: root.id } : {}) }
      if (why) {
        asking.set(id, asks)
        waiting.set(root.id, row)
      } else if (!working.has(root.id)) working.set(root.id, { ...row, at: root.time.busy ?? root.time.updated })
    }
    for (const id of waiting.keys()) working.delete(id)

    const midnight = new Date().setHours(0, 0, 0, 0), since = Date.now() - LEFT_MS
    const done: Row[] = [], left: Row[] = []
    const rest = list.filter((s: any) => !s.parentID && !s.time.archived && s.time.idle >= Math.min(midnight, since) && !working.has(s.id) && !waiting.has(s.id))
    await Promise.all(rest.map(async (s: any) => {
      const at = s.time.idle, unread = !s.time.viewed || s.time.viewed < at, row = { id: s.id, title: await nameOf(s), at }
      if (s.outcome === "failed" && unread && at >= midnight) return void waiting.set(s.id, { ...row, note: "stopped with an error" })
      // One he never looked at, stopped by a program, is that program's.
      const end = at >= since && (s.outcome === "succeeded" || s.time.viewed) ? ends(s) : null, why = end ? await end.sure : ""
      if (why) left.push({ ...row, note: why })
      else if (s.outcome === "succeeded" && at >= midnight) done.push({ ...row, note: unread ? "new" : end?.no ? STANDS.no : "" })
    }))
    home = {
      working: [...working.values()].sort((a, b) => b.at - a.at),
      waiting: [...waiting.values()].sort((a, b) => b.at - a.at),
      left: left.sort((a, b) => b.at - a.at),
      done: done.sort((a, b) => b.at - a.at),
    }

    // The chat on screen, plus any other chat a panel or line is showing for the first time.
    const show = new Set([screen().sessionId, ...wanted].filter(Boolean) as string[])
    wanted.clear()
    for (const id of show) {
      // In a helper's chat the panel goes on showing the chat that helper works for.
      const root = (await rootOf(id))?.id ?? id
      if (root !== id && dirty.delete(id)) dirty.add(root)
      await loadChat(root, busy, asking)
      if (root !== id) chats.set(id, chats.get(root)!)
    }
  }

  async function runPage(id: string): Promise<Tick[]> {
    const res = await Server.RpcAsync("stolos", "page", { session: id })
    return res.ok ? ticksFromRunPage(res.json?.output?.text ?? res.json?.text ?? "") : []
  }

  async function loadChat(id: string, busy: string[], asking: Map<string, Asks>) {
    const before = chats.get(id)
    const stale = !before || dirty.delete(id)
    const [children, recent, fromPage] = await Promise.all([
      get(`/api/session?parentID=${id}&limit=100`),
      stale ? messages(id, 40) : null,
      stale ? runPage(id) : null,
    ])
    const helpers: Helper[] = await Promise.all(
      children.filter((c: any) => busy.includes(c.id)).map(async (c: any) => ({
        id: c.id,
        title: await nameOf(c),
        since: c.time.created,
        doing: asking.get(c.id)?.why ?? (await doingNow(c.id)),
      })),
    )
    let { page = false, ticks = [], check = null, last = "" }: Partial<Chat> = before ?? {}
    if (recent) {
      // Only the newest messages are read again. What was seen in older ones still holds.
      const known = heard.get(id), from = Number(recent.at(-1)?.time?.created) || 0
      const noes = [...noesIn(recent), ...(known?.noes ?? []).filter((at) => at < from)], checks = [...checksIn(recent), ...(known?.checks ?? []).filter((c) => c.at < from)]
      const here = new Set(recent.map((m) => m.id)), lines = [...noLines(recent), ...(known?.lines ?? []).filter((l) => !l.ids.some((one) => here.has(one)))]
      heard.set(id, { ...(await told.of(id, recent)), noes, lines, checks })
      page = fromPage!.length > 0
      ticks = page ? fromPage! : ticksFromMessages(recent)
      check = lastCheck(recent) ?? check
      last = newestRequest(recent).findLast((m) => m.type === "assistant")?.id ?? ""
    }
    const works = busy.includes(id), { said, ends: over, noes, lines, checks } = heard.get(id)!
    const asks = [id, ...helpers.map((h) => h.id)].flatMap((one) => asking.get(one) ?? [])
    chats.set(id, {
      page, ticks, check, last, works, noes: lines,
      fails: stillFailing(checks, over, check),
      asked: page ? [] : askedFor(said, over, { works: works || helpers.length > 0, waits: asks.length > 0, checks, noes }),
      more: said.length >= TOLD,
      helpers: helpers.sort((a, b) => a.since - b.since),
      wants: asks.flatMap((a) => a.wants),
    })
  }

  function refresh() {
    pending = true
    if (running) return
    running = true
    task.spawn(async () => {
      try {
        while (pending && screen().visible && Server.IsLive()) {
          await task.wait(Math.max(0.05, (last + GAP_MS - Date.now()) / 1000))
          pending = false
          last = Date.now()
          await load()
          const next = JSON.stringify([home, [...chats]])
          if (next !== stamp) {
            stamp = next
            changed.Fire()
          }
          tick()
        }
      } catch (error) {
        console.warn("stolos: could not look", String(error))
      } finally {
        running = false
      }
    })
  }

  /** What Stolos has that is not here. */
  async function askStolos() {
    const res = await Server.RpcAsync("stolos", "runs", {})
    const said = res.ok ? (res.json?.output ?? res.json) : null
    if (!said || JSON.stringify(said) === JSON.stringify(stolos)) return
    stolos = { there: said.there === true, runs: said.runs ?? [] }
    changed.Fire()
  }
  function keepAsking() {
    task.delay(ASK_S, async () => {
      try {
        if (screen().visible && !screen().sessionId && Server.IsLive()) await askStolos()
      } catch {
        // asked again in a moment
      }
      keepAsking()
    })
  }

  /** While something runs, redraw twice a minute so "how long" stays true. No requests. */
  function tick() {
    if (ticking || !home.working.length) return
    ticking = true
    task.delay(30, () => {
      ticking = false
      if (screen().visible) changed.Fire()
      tick()
    })
  }

  for (const name of EVENTS) {
    Server.OnEvent(name, { allServers: false }).Connect((event: any) => {
      if (event.data?.sessionID) dirty.add(event.data.sessionID)
      if (name === "session.revert.") {
        told.forget(event.data?.sessionID)
        heard.delete(event.data?.sessionID)
      }
      refresh()
    })
  }
  const look = () => {
    refresh()
    task.spawn(() => askStolos().catch(() => {}))
  }
  /** The app itself calls a chat seen only once the mouse or a key moves in it, and until then it says "new" here. */
  async function seen(id: string) {
    const { idle = 0, viewed = 0 } = (await get(`/api/session/${id}`))?.time ?? {}
    if (idle > viewed && screen().sessionId === id) await Server.RequestAsync("POST", `/api/session/${id}/view`, { idle })
  }
  Server.Connected.Connect(look)
  App.RouteChanged.Connect(() => {
    const id = screen().sessionId
    // He comes to the start screen to look: no waiting for the next time.
    if (!id) last = 0
    look()
    if (id) task.delay(SEEN_S, () => task.spawn(() => seen(id).catch(() => {})))
  })
  look()
  keepAsking()

  return {
    changed,
    refresh,
    /** Changes when the content changes, and once a minute so ages stay right. */
    version: () => `${changed.Version()}:${Math.floor(Date.now() / 60000)}`,
    home: () => withRuns(home, stolos.runs, new Date().setHours(0, 0, 0, 0)),
    /** Stolos is on this computer, so a chat can be opened there. */
    stolos: () => stolos.there,
    /** The runs that are in Stolos only, the newest first. */
    runs: () => [...stolos.runs].sort((a, b) => b.at - a.at),
    openInStolos: (id: string) => task.spawn(() => Server.RpcAsync("stolos", "open", { run: id }).catch(() => {})),
    chat(id: string): Chat | undefined {
      if (!chats.has(id) && !wanted.has(id)) {
        wanted.add(id)
        refresh()
      }
      return chats.get(id)
    },
  }
}
export type Data = ReturnType<typeof createData>
