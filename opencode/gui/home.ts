// Start screen: short lists across every chat. Draws nothing at all when there is nothing.
import ui from "@opencode/ui"
import { ago, lasted } from "./parse"
import { heading } from "./panel"
import { inPlace, type Placed, type Places } from "./still"
import type { Data } from "./data"

const MOST = 5
/** While his mouse is on the lists the rows keep their places, for so long: it may have left the window without a word. */
const STILL_MS = 30_000

/** How a chat stands, in the words that fit it wherever its row is. */
function stands(row: Placed, now: number): string {
  if (row.list === "waiting") return row.note
  if (row.list === "working") return (row.note ? `${row.note} · ` : "") + lasted(now - row.at)
  return (row.note ? `${row.note} · ` : "") + ago(row.at, now)
}

export function homeView(ctx: any, data: Data) {
  const Tabs = ctx.GetService("Tabs")
  /** The lists he has opened to their end. */
  const whole = new Set<string>()
  let places: Places | null = null
  let over = false, put = 0
  ctx.GetService("App").RouteChanged.Connect(() => void (over = false))

  return (view: any) => {
    const home = data.home(), now = Date.now()
    if (!over || now - put > STILL_MS) places = null
    if (!places) put = now
    places = inPlace(places, home)
    const lists = places
    return view.Memo("home", `${data.version()}:${over ? put : ""}:${[...whole]}`, () => {
      if (!Object.values(lists).some((rows) => rows.length)) return null
      const list = (title: string, here: Placed["list"]) => {
        const rows = lists[here]
        if (!rows.length) return null
        const all = whole.has(title), shown = all ? rows : rows.slice(0, MOST)
        return ui.col({ w: "full", gap: 2 }, [
          heading(title, rows.length > shown.length ? `${shown.length} of ${rows.length}` : ""),
          ...shown.map((row) => {
            const moved = row.list !== here
            return ui.row(
              {
                key: `chat-${row.root ?? row.id}`, w: "full", px: 8, h: 28, mx: -8, gap: 12, align: "center", radius: 6,
                cursor: "pointer", hover: "surface-hover", role: "button", label: `Open ${row.title}`,
                onPress: view.Handler(() => (row.stolos ? data.openInStolos(row.id) : Tabs.Open({ sessionId: row.id, focus: true }))),
              },
              [
                ui.text(row.title, { grow: 1, size: 13, truncate: true }),
                ui.text((moved && row.list === "done" ? "done · " : "") + stands(row, now), { size: 12, color: moved && row.list !== "done" ? "text-strong" : "text-weak", tabular: true }),
              ],
            )
          }),
          rows.length > MOST
            ? ui.row({ w: "full", justify: "start", mx: -8 }, [
                ui.button({
                  text: all ? "Show fewer" : `Show all ${rows.length}`,
                  variant: "ghost",
                  size: "small",
                  onPress: view.Handler(() => {
                    if (!whole.delete(title)) whole.add(title)
                    data.changed.Fire()
                  }),
                }),
              ])
            : null,
        ])
      }
      const hover = view.Handler((event: any) => {
        over = event.entered === true
        if (!over) data.changed.Fire()
      })
      return ui.col({ w: "full", maxW: 880, gap: 16, pt: 24, px: 8, onHover: hover }, [
        list("Waiting for you", "waiting"),
        list("Working", "working"),
        list("Not finished", "left"),
        list("Done today", "done"),
      ])
    })
  }
}