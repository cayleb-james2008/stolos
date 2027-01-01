// Start screen: short lists across every chat. Draws nothing at all when there is nothing.
import ui from "@opencode/ui"
import { ago, lasted, type Row } from "./parse"
import { heading } from "./panel"
import type { Data } from "./data"

const MOST = 5

export function homeView(ctx: any, data: Data) {
  const Tabs = ctx.GetService("Tabs")
  /** The lists he has opened to their end. */
  const whole = new Set<string>()

  return (view: any) => {
    const home = data.home()
    return view.Memo("home", `${data.version()}:${[...whole]}`, () => {
      if (!home.working.length && !home.waiting.length && !home.left.length && !home.done.length) return null
      const now = Date.now()
      const list = (title: string, rows: Row[], when: (row: Row) => string) => {
        if (!rows.length) return null
        const all = whole.has(title), shown = all ? rows : rows.slice(0, MOST)
        return ui.col({ w: "full", gap: 2 }, [
          heading(title, rows.length > shown.length ? `${shown.length} of ${rows.length}` : ""),
          ...shown.map((row) =>
            ui.row(
              {
                key: `chat-${row.id}`, w: "full", px: 8, h: 28, mx: -8, gap: 12, align: "center", radius: 6,
                cursor: "pointer", hover: "surface-hover", role: "button", label: `Open ${row.title}`,
                onPress: view.Handler(() => (row.stolos ? data.openInStolos(row.id) : Tabs.Open({ sessionId: row.id, focus: true }))),
              },
              [
                ui.text(row.title, { grow: 1, size: 13, truncate: true }),
                ui.text(when(row), { size: 12, color: "text-weak", tabular: true }),
              ],
            ),
          ),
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
      const noted = (row: Row) => (row.note ? `${row.note} · ${ago(row.at, now)}` : ago(row.at, now))
      return ui.col({ w: "full", maxW: 880, gap: 16, pt: 24, px: 8 }, [
        list("Waiting for you", home.waiting, (row) => row.note),
        list("Working", home.working, (row) => (row.note ? `${row.note} · ` : "") + lasted(now - row.at)),
        list("Not finished", home.left, noted),
        list("Done today", home.done, noted),
      ])
    })
  }
}