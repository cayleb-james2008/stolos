// Keeps what the screens show, from OpenCode's own server. Looks again only after a server event or a
// change of screen, never more than once every two seconds, and not at all while neither shows.
import { askedFor, type Asked, type End, type Said } from "./asked"
import { checksIn, lastCheck, stillFailing, type Check, type Ran } from "./checks"
import { createEnds } from "./ends"
import { asksHim } from "./may"
import { chatName, firstText, isPoorName } from "./names"
import { changedLines, doing, LEFT_MS, newestRequest, noesIn, noLines, ticksFromMessages, ticksFromRunPage, withRuns, type Home, type Noes, type Row, type Tick } from "./parse"
import { createRecent } from "./recent"
import { saidLast, standing, type Standing } from "./side"
import { createStolos } from "./stolos"
import { createTold } from "./told"
import { STANDS, WAITING } from "./words"

export type Helper = { id: string; title: string; role: string; since: number; doing: string; waits: boolean }
/** A file that is to change, and the lines that would. */
type Wish = { file: string; lines: string[] }
/** `root`: the chat itself, when a helper of it is on the screen. `step`: what its agent does now. `page`: the ticks are the
 *  boxes of its run page, else the steps its agent wrote down. `shots`: the pictures it has, by key. `fails`: checks that still
 *  fail, beside the last one. `last`: the first message of the newest answer, which is how the app calls all of it. */
export type Chat = { root: string; stands: Standing; step: string; ticks: Tick[]; page: boolean; asked: Asked[]; helpers: Helper[]; check: Check | null; fails: Check[]; shots: string[]; noes: Noes[]; asks: string; wants: Wish[]; works: boolean; last: string }
/** A row about another chat. `seen`: nothing new in it, he was in it lately. */
export type Other = Row & { list: keyof Home | "seen" }

const GAP_MS = 2000
const NO_NAME = "Untitled session"
/** So many other chats stand beside the one he is in. */
const OTHERS = 5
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
  /** The chats he was in last. */
  let used: Row[] = []
  let stamp = ""
  let pending = false
  let running = false
  let last = 0
  let ticking = false
  // Chats that had an event since they were last read. A chat's messages are read again only then.
  const dirty = new Set<string>()
  const newest = new Map<string, { step: string; said: string }>() // what a helper or another chat does and said last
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
  const recent = createRecent(messages)
  const stolos = createStolos(ctx, screen, () => changed.Fire())
  /** What is known of each chat's requests; how the newest one stands changes without a word in it. */
  const heard = new Map<string, { said: Said[]; ends: End[]; noes: number[]; lines: Noes[]; checks: Ran[] }>()

  /** `mine`: the chat on the screen has more to read, so it is not ticked off here. */
  async function doingNow(id: string, mine = false): Promise<{ step: string; said: string }> {
    if ((mine ? dirty.has(id) : dirty.delete(id)) || !newest.has(id)) {
      const last = await messages(id, 3)
      newest.set(id, { step: doing(last), said: saidLast(last) || newest.get(id)?.said || "" })
    }
    return newest.get(id)!
  }

  /** A chat has no name until its model has given it one, and may never get one, or only the beginning of a command. Then it
   *  goes by what he said first. */
  async function nameOf(chat: any): Promise<string> {
    const title = typeof chat?.title === "string" ? chat.title : ""
    if (title && !isPoorName(title)) return title
    if (!chat?.id) return NO_NAME
    if (!begun.get(chat.id)) begun.set(chat.id, chatName(firstText(await get(`/api/session/${chat.id}/message?order=asc&limit=3`)), 80) || chatName(title))
    return begun.get(chat.id) || NO_NAME
  }

  /** The chat on screen, if a chat or the home screen is showing at all. */
  function screen(): { visible: boolean; sessionId?: string } {
    const route = App.Route()
    return { visible: route.kind !== "settings", sessionId: route.sessionId }
  }

  /** `what`: the question itself, or the step that needs his yes. */
  type Asks = { why: string; what: string; wants: Wish[] }
  async function asksYou(id: string): Promise<Asks> {
    const [asked, forms] = await Promise.all([get(`/api/session/${id}/permission`), get(`/api/session/${id}/form`)])
    const files = (asked ?? []).flatMap((a: any) => a.metadata?.files ?? []).filter((f: any) => f?.file && typeof f.patch === "string")
    return { why: asked?.length ? "needs your OK" : forms?.length ? "asked you a question" : "", what: asksHim(asked, forms), wants: files.map((f: any) => ({ file: f.file, lines: changedLines(f.patch, WISH_LINES) })) }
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
      const row: Row = { id: why ? id : root.id, title: await nameOf(root), at: (await session(id)).time.created, note: why, ...(asks.what ? { said: asks.what } : {}), ...(why && id !== root.id ? { root: root.id } : {}) }
      if (why) {
        asking.set(id, asks)
        waiting.set(root.id, row)
      } else if (!working.has(root.id)) working.set(root.id, { ...row, at: root.time.busy ?? root.time.updated })
    }
    for (const id of waiting.keys()) working.delete(id)
    const here = screen().sessionId, mine = here ? (await rootOf(here))?.id : undefined
    await Promise.all([...working.values()].map(async (row) => void (row.said = row.id === mine ? "" : (await doingNow(row.id)).said)))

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

    const last = (s: any): number => Number(s.time.idle) || Number(s.time.updated) || 0
    used = await Promise.all(list.filter((s: any) => !s.parentID && !s.time.archived && s.time.viewed).sort((a: any, b: any) => last(b) - last(a)).slice(0, 2 * OTHERS)
      .map(async (s: any) => ({ id: s.id, title: await nameOf(s), at: last(s), note: "" })))

    // The chat on screen, plus any other chat a panel or line is showing for the first time.
    const show = new Set([screen().sessionId, ...wanted].filter(Boolean) as string[])
    wanted.clear()
    for (const id of show) {
      // In a helper's chat the panel goes on showing the chat that helper works for.
      const root = (await rootOf(id))?.id ?? id
      if (root !== id && dirty.delete(id)) dirty.add(root)
      await loadChat(root, await session(root), busy, asking)
      if (root !== id) chats.set(id, chats.get(root)!)
    }
  }

  async function runPage(id: string): Promise<Tick[]> {
    const res = await Server.RpcAsync("stolos", "page", { session: id })
    return res.ok ? ticksFromRunPage(res.json?.output?.text ?? res.json?.text ?? "") : []
  }

  async function loadChat(id: string, session: any, busy: string[], asking: Map<string, Asks>) {
    const before = chats.get(id), works = busy.includes(id)
    // Its end is no event of its own, so the chat is read once more when it has come to rest.
    const stale = !before || dirty.delete(id) || before.works !== works || !recent.has(id)
    const [children, read, fromPage] = await Promise.all([
      get(`/api/session?parentID=${id}&limit=100`),
      stale ? recent.of(id) : null,
      stale ? runPage(id) : null,
    ])
    const helpers: Helper[] = await Promise.all(
      children.filter((c: any) => busy.includes(c.id)).map(async (c: any) => ({
        id: c.id,
        title: await nameOf(c),
        role: String(c.agent ?? ""),
        since: c.time.created,
        doing: asking.get(c.id)?.what || asking.get(c.id)?.why || (await doingNow(c.id)).step,
        waits: asking.has(c.id),
      })),
    )
    let { page = false, ticks = [], check = null, last = "", step = "", shots = [] }: Partial<Chat> = before ?? {}
    const asks = [id, ...helpers.map((h) => h.id)].flatMap((one) => asking.get(one) ?? [])
    const goes = { works: works || helpers.length > 0, waits: asks.length > 0 }
    let stands = before?.stands
    if (read) {
      // Only the newest messages are read again. What was seen in older ones still holds.
      const now = read.messages, known = heard.get(id), from = Number(now.at(-1)?.time?.created) || 0
      const noes = [...noesIn(now), ...(known?.noes ?? []).filter((at) => at < from)], checks = [...checksIn(now), ...(known?.checks ?? []).filter((c) => c.at < from)]
      const here = new Set(now.map((m) => m.id)), lines = [...noLines(now), ...(known?.lines ?? []).filter((l) => !l.ids.some((one) => here.has(one)))]
      heard.set(id, { ...(await told.of(id, now)), noes, lines, checks })
      page = fromPage!.length > 0
      ticks = page ? fromPage! : ticksFromMessages(now)
      check = lastCheck(now) ?? check
      last = newestRequest(now).findLast((m) => m.type === "assistant")?.id ?? ""
      step = doing(now)
      shots = read.pictures.map((p) => p.key)
      stands = standing(session, now, goes)
      // The same chat seen from another one says its newest words too.
      newest.set(id, { step, said: stands.said || newest.get(id)?.said || "" })
    }
    const { said, ends: over, noes, lines, checks } = heard.get(id)!
    chats.set(id, {
      root: id, page, ticks, check, last, works, shots, noes: lines,
      stands: { ...stands!, how: goes.waits ? "waits" : goes.works ? "works" : standing(session, [], goes).how, to: Number(session?.time?.idle) || 0 },
      step: works ? step : helpers.length ? WAITING : "",
      fails: stillFailing(checks, over, check),
      asked: page ? [] : askedFor(said, over, { ...goes, checks, noes }),
      helpers: helpers.sort((a, b) => a.since - b.since),
      asks: asks.find((a) => a.what)?.what ?? "",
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
          const next = JSON.stringify([home, used, [...chats]])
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
        recent.forget(event.data?.sessionID)
      }
      refresh()
    })
  }
  const look = () => {
    refresh()
    stolos.look()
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

  const lists = (): Home => withRuns(home, stolos.runs(), new Date().setHours(0, 0, 0, 0))

  return {
    changed,
    refresh,
    /** Changes when the content changes, and once a minute so ages stay right. */
    version: () => `${changed.Version()}:${Math.floor(Date.now() / 60000)}`,
    home: lists,
    /** Stolos is on this computer, so a chat can be opened there. */
    stolos: stolos.there,
    /** The runs that are in Stolos only, the newest first. */
    runs: () => [...stolos.runs()].sort((a, b) => b.at - a.at),
    openInStolos: stolos.open,
    plans: stolos.plans,
    /** The newest pictures of a chat; what is in them is not part of `Chat`, for that is compared again and again. */
    pictures: (root: string) => recent.pictures(root),
    /** What else goes on: what waits for him, what works, what is done and he has not seen. Then the chats he was in last. */
    others(root: string): Other[] {
      const all = lists(), of = (list: keyof Home) => all[list].map((row): Other => ({ ...row, list })), isNew = (row: Row) => row.note.startsWith("new")
      const first = [...of("waiting"), ...of("working"), ...of("done").filter(isNew)], there = new Set(first.map((row) => row.root ?? row.id))
      const rest = [...used, ...all.done.filter((row) => row.stolos && !isNew(row))].filter((row) => !there.has(row.id)).sort((a, b) => b.at - a.at)
      return [...first, ...rest.map((row): Other => ({ ...row, list: "seen" }))].filter((row) => (row.root ?? row.id) !== root).slice(0, OTHERS)
    },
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
