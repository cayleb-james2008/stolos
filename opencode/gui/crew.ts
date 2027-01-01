// How the chat stands, in its own words, and who works on it.
import ui from "@opencode/ui"
import { card, hairline, pressRow, type Soldiers } from "./bits"
import { lasted } from "./parse"
import { moment, openTicks, titleOf, took, type Standing } from "./side"
import type { Chat } from "./data"

const COLORS: Partial<Record<Standing["how"], string>> = { waits: "status-warning", failed: "status-danger" }


export function crewCard(view: any, chat: Chat, soldier: Soldiers, open: (id: string) => void) {
  const { stands, helpers } = chat, now = Date.now(), works = stands.how === "works"
  const over = !works && stands.how !== "waits" && stands.to ? " " + moment(stands.to, now) : ""
  const aside = works || stands.how === "waits" ? (stands.from ? lasted(now - stands.from) : "") : stands.from ? took(stands.to - stands.from - stands.waited) : ""
  // What it wants to know says more than what it said before.
  const asks = stands.how === "waits" ? chat.asks : ""
  return card([
    ui.row({ w: "full", gap: 12, pad: 12, align: "start" }, [
      soldier("coordinator", "coordinator", 28, works && !helpers.length),
      ui.col({ grow: 1, minW: 0, gap: 4 }, [
        ui.row({ w: "full", gap: 8, align: "center" }, [
          ui.text(titleOf(stands.how, openTicks(chat.ticks).length > 0) + over, { size: 14, weight: "semibold", color: (COLORS[stands.how] ?? "text-strong") as any, grow: 1, truncate: true }),
          aside ? ui.text(aside, { size: 12, color: "text-weak", tabular: true }) : null,
        ]),
        asks || stands.said ? ui.text(asks || stands.said, { size: 13, color: asks ? "text-strong" : "text-base", wrap: true, maxLines: 4, w: "full" }) : null,
        chat.step && !asks ? ui.shimmer(chat.step, { size: 12, color: "text-weak", truncate: true, w: "full" }) : null,
      ]),
    ]),
    ...(helpers.length ? [hairline()] : []),
    helpers.length
      ? ui.col({ w: "full", pad: 4, gap: 2 }, helpers.map((h) =>
          pressRow(view, `helper-${h.id}`, `Open ${h.title}`, () => open(h.id), [
            soldier(h.title, h.role, 28, !h.waits),
            ui.col({ grow: 1, minW: 0, gap: 1 }, [
              ui.text(h.title, { size: 13, weight: "medium", color: "text-strong", truncate: true, w: "full" }),
              ui.text(h.doing, { size: 12, color: (h.waits ? "status-warning" : "text-weak") as any, truncate: true, w: "full" }),
            ]),
            ui.text(lasted(now - h.since), { size: 12, color: "text-weak", tabular: true }),
          ], { px: 8, py: 6, gap: 12 }),
        ))
      : null,
  ])
}