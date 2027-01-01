// Under the crew and the pictures: how far it is, how the checks went, his other chats, and how full his plans are.
import ui from "@opencode/ui"
import { card, heading, pressRow } from "./bits"
import { ago, lasted } from "./parse"
import { ifCut, LOW, moment, openTicks, OUT, type Plan } from "./side"
import { STANDS } from "./words"
import type { Chat, Other } from "./data"

const FEW = 4
const ring = () => ui.box({ w: 14, h: 18, align: "center", justify: "center" }, [ui.box({ w: 9, h: 9, radius: 5, border: "icon-weak", borderWidth: 1 }, [])])
const dot = (color: string, more: object = {}) => ui.box({ w: 14, h: 18, align: "center", justify: "center" }, [ui.box({ w: 7, h: 7, radius: 4, fill: color, ...more } as any, [])])

/** How far it is. The steps its agent takes next are listed, one line each; the boxes of a run page are mostly his own words,
 *  which he knows, so they wait behind a press. What is done is never listed: he was there. */
export function progress(view: any, chat: Chat, all: boolean, turn: () => void) {
  const open = openTicks(chat.ticks), cut = chat.asked.filter((a) => a.stands === "stopped" || a.stands === "failed" || a.stands === "check")
  const rows = [...cut.map((a) => ({ text: a.text, full: a.text, note: STANDS[a.stands] })), ...open.map((o) => ({ ...o, note: "" }))]
  if (!rows.length) return null
  const done = chat.ticks.length - open.length, few = chat.page ? 0 : FEW
  return ui.col({ w: "full", gap: 8 }, [
    heading(chat.ticks.length ? "Progress" : "Not finished", chat.ticks.length ? `${done} of ${chat.ticks.length} done` : ""),
    chat.ticks.length > 1 ? ui.progressBar({ value: done, max: chat.ticks.length, height: 4 }) : null,
    !all && !few ? null : ui.col({ w: "full", gap: 4 }, [
      ...(all ? rows : rows.slice(0, few)).map((row) =>
        ui.row({ w: "full", gap: 8, align: "start" }, [
          row.note ? dot("status-danger") : ring(),
          ui.col({ grow: 1, minW: 0, gap: 1 }, [
            ui.text(row.text, { w: "full", size: 13, color: "text-strong", truncate: !all, wrap: all, maxLines: all ? 3 : 1, help: ifCut(row.full) }),
            row.note ? ui.text(row.note, { size: 12, color: "text-weak" }) : null,
          ]),
        ]),
      ),
    ]),
    rows.length > few
      ? ui.row({ w: "full", justify: "start", mx: -8 }, [ui.button({ text: all ? "Show less" : few ? `Show all ${rows.length}` : `Show the ${rows.length} still open`, variant: "ghost", size: "small", onPress: view.Handler(turn) })])
      : null,
  ])
}

/** A check in one line; the command behind it shows on pointing. */
export function checkLines(chat: Chat) {
  const last = chat.check && chat.check.verdict !== "ran" ? [chat.check] : []
  const rows = [...chat.fails, ...last].map((c) => {
    const bad = c.verdict === "failed"
    return ui.row({ w: "full", gap: 8, align: "center", help: c.command }, [
      ui.icon(bad ? "circle-x" : "circle-check", { size: 14, color: (bad ? "status-danger" : "status-success") as any }),
      ui.text(bad ? "A check fails" : "Last check passed", { size: 13, color: "text-strong", grow: 1, truncate: true }),
      c.detail ? ui.text(c.detail, { size: 12, color: "text-weak", tabular: true }) : null,
    ])
  })
  return rows.length ? ui.col({ w: "full", gap: 6 }, rows) : null
}

/** One that works has a mark that blinks, as its soldier has in its own panel. */
const MARKS: Record<Other["list"], [string, object]> = { waiting: ["status-warning", {}], working: ["text-strong", { loop: "blink:1.4:0.25" }], left: ["icon-weak", {}], done: ["status-success", {}], seen: ["", {}] }
export function others(view: any, rows: Other[], open: (row: Other) => void) {
  if (!rows.length) return null
  const now = Date.now()
  return ui.col({ w: "full", gap: 8 }, [
    heading("Your other chats"),
    card(rows.map((row) => {
      const [color, more] = MARKS[row.list]
      const line = row.list === "waiting" ? row.said || row.note : row.list === "working" ? row.said || row.note : row.stolos ? "opens in Stolos" : ""
      return pressRow(view, `other-${row.id}`, `Open ${row.title}`, () => open(row), [
        color ? dot(color, more) : ui.box({ w: 14, h: 18 }, []),
        ui.col({ grow: 1, minW: 0, gap: 1 }, [
          ui.text(row.title, { size: 13, color: "text-strong", truncate: true, w: "full" }),
          line ? ui.text(line, { size: 12, color: (row.list === "waiting" ? "status-warning" : "text-weak") as any, truncate: true, w: "full" }) : null,
        ]),
        ui.text(row.list === "working" ? lasted(now - row.at) : ago(row.at, now), { size: 12, color: "text-weak", tabular: true }),
      ], { px: 8, py: 6, gap: 8 })
    }), { pad: 4, gap: 2 }),
  ])
}

export function plans(rows: Plan[]) {
  if (!rows.length) return null
  const now = Date.now()
  return ui.col({ w: "full", gap: 10 }, [
    heading("Your plans"),
    ...rows.map((p) => {
      const tone = p.percent >= OUT ? "danger" : p.percent >= LOW ? "warning" : "neutral"
      return ui.col({ w: "full", gap: 5 }, [
        ui.row({ w: "full", gap: 8, align: "center" }, [
          ui.text(p.name, { size: 13, color: "text-strong", grow: 1, truncate: true }),
          ui.text(`${p.percent}% used`, { size: 12, color: (tone === "danger" ? "status-danger" : tone === "warning" ? "status-warning" : "text-weak") as any, tabular: true }),
        ]),
        ui.progressBar({ value: p.percent, max: 100, height: 4, tone }),
        ui.text([p.window, p.resets > now ? "starts over " + moment(p.resets, now) : ""].filter(Boolean).join(" · "), { size: 11, color: "text-weak", truncate: true, w: "full" }),
      ])
    }),
  ])
}