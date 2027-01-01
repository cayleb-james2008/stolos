// The side panel: what was asked and how it stands, who is working, what was last checked.
import ui from "@opencode/ui"
import { counted } from "./asked"
import type { Check } from "./checks"
import { lasted } from "./parse"
import { STANDS, type Stands } from "./words"
import type { Chat, Data } from "./data"

const SHOWN = 6

/** A view that fails draws nothing this once. The app would leave out for good one that throws. */
export const steady = (name: string, render: (view: any, props: any) => any) => (view: any, props: any) => {
  try {
    return render(view, props)
  } catch (error) {
    console.warn(`stolos: ${name} could not be drawn`, String(error))
    return null
  }
}

export const heading = (text: string, aside = "") =>
  ui.row({ w: "full", gap: 8, align: "center" }, [
    ui.text(text, { size: 11, weight: "semibold", color: "text-base" }),
    aside ? ui.text(aside, { size: 11, color: "text-weak", tabular: true }) : null,
  ])

const VERDICT: Record<Check["verdict"], [string, string]> = {
  passed: ["Passed", "status-success"],
  failed: ["Failed", "status-danger"],
  ran: ["Ran", "text-weak"],
}
const WRONG = new Set<Stands>(["failed", "check"])

const checked = (title: string, check: Check, verdict = VERDICT[check.verdict][0]) =>
  ui.col({ w: "full", gap: 4 }, [
    heading(title),
    ui.text(verdict, { size: 13, weight: "medium", color: VERDICT[check.verdict][1] as any }),
    check.detail && check.detail !== verdict ? ui.text(check.detail, { size: 12, wrap: true, maxLines: 2, w: "full" }) : null,
    ui.text(check.command, { size: 11, mono: true, color: "text-weak", truncate: true, w: "full" }),
  ])

/** `open`: a step or a box that is still to be done. */
type Line = { text: string; stands: Stands | "open" }

/** The same marks as in Stolos: a tick, what went wrong, what was stopped, what waits for him, and a ring for the rest. */
const MARKS: Partial<Record<Line["stands"], [string, string]>> = {
  done: ["circle-check", "status-success"], failed: ["circle-x", "status-danger"], check: ["circle-x", "status-danger"],
  stopped: ["circle-ban-sign", "icon-weak"], no: ["circle-ban-sign", "icon-weak"],
}
function mark(stands: Line["stands"]) {
  const [icon, color] = MARKS[stands] ?? []
  if (icon) return ui.icon(icon, { size: 14, mt: 2, color: color as any })
  const round = stands === "waits" ? { w: 8, h: 8, radius: 4, fill: "status-warning" } : { w: 10, h: 10, radius: 5, border: "icon-weak", borderWidth: 1 }
  return ui.box({ w: 14, h: 18, align: "center", justify: "center" }, [ui.box(round as any, [])])
}

/** What a helper or the chat wants to change, as far as he has to see it to say yes. */
const wishes = (chat: Chat) =>
  chat.wants.map((w) =>
    ui.col({ w: "full", gap: 4 }, [
      heading(`It wants to change ${w.file}`),
      ...w.lines.map((l) => ui.text(l, { size: 11, mono: true, wrap: true, maxLines: 3, w: "full", color: (l.startsWith("+") ? "status-success" : "status-danger") as any })),
    ]),
  )

export function panelView(ctx: any, data: Data) {
  const Tabs = ctx.GetService("Tabs")
  let all = false

  return (view: any, props: any) => {
    const chat = data.chat(props.sessionId)
    return view.Memo("panel", `${props.sessionId}:${data.version()}:${all}`, () => {
      const page = (children: any[]) =>
        ui.col({ w: "full", h: "full", pad: 16, gap: 20, fill: "bg-base", scrollY: true, key: "stolos-panel" }, children)
      const there = data.stolos()
        ? ui.row({ w: "full", justify: "start", mx: -8 }, [
            ui.button({ text: "Open in Stolos", variant: "ghost", size: "small", onPress: view.Handler(() => data.openInStolos(props.sessionId)) }),
          ])
        : null
      if (!chat) return page([ui.text("Looking…", { size: 13, color: "text-weak" })])
      if (!chat.ticks.length && !chat.asked.length && !chat.helpers.length && !chat.check) {
        return page([ui.text("Nothing to track yet. When work gets going, it shows up here.", { size: 13, color: "text-weak", wrap: true }), there])
      }

      const list = (title: string, lines: Line[], count: string) =>
        lines.length
          ? ui.col({ w: "full", gap: 8 }, [
              heading(title, count),
              ...(all ? lines : lines.slice(0, SHOWN)).map((l) =>
                ui.row({ w: "full", gap: 8, align: "start" }, [
                  mark(l.stands),
                  ui.col({ grow: 1, gap: 2 }, [
                    ui.text(l.text, { w: "full", size: 13, wrap: true, maxLines: all ? 6 : 2, color: l.stands === "done" ? "text-weak" : "text-strong" }),
                    l.stands !== "open" && STANDS[l.stands] ? ui.text(STANDS[l.stands], { size: 12, color: WRONG.has(l.stands) ? "status-danger" : "text-weak" }) : null,
                  ]),
                ]),
              ),
              lines.length > SHOWN
                ? ui.button({
                    text: all ? "Show fewer" : `Show all ${lines.length}`,
                    variant: "ghost",
                    size: "small",
                    onPress: view.Handler(() => {
                      all = !all
                      data.changed.Fire()
                    }),
                  })
                : null,
            ])
          : null
      // Unfinished boxes first: they are what he is still waiting for.
      const boxes = [...chat.ticks].sort((a, b) => Number(a.done) - Number(b.done)).map((t): Line => ({ text: t.text, stands: t.done ? "done" : "open" }))
      const ticked = `${chat.ticks.filter((t) => t.done).length} of ${chat.ticks.length} done`

      return page([
        ...wishes(chat),
        chat.page
          ? list("What you asked for", boxes, ticked)
          : list("What you asked for", chat.asked, chat.more ? "" : counted(chat.asked)),
        chat.page ? null : list("Steps", boxes, ticked),
        chat.helpers.length
          ? ui.col({ w: "full", gap: 4 }, [
              heading("Working now"),
              ...chat.helpers.map((helper) =>
                ui.col(
                  {
                    key: `helper-${helper.id}`, w: "full", px: 8, py: 6, mx: -8, gap: 2, radius: 6,
                    cursor: "pointer", hover: "surface-hover", role: "button", label: `Open ${helper.title}`,
                    onPress: view.Handler(() => Tabs.Open({ sessionId: helper.id, focus: true })),
                  },
                  [
                    ui.text(helper.title, { size: 13, truncate: true, w: "full" }),
                    ui.text(`${helper.doing} · ${lasted(Date.now() - helper.since)}`, { size: 12, color: "text-weak" }),
                  ],
                ),
              ),
            ])
          : null,
        ...chat.fails.map((check) => checked("A check still fails", check, check.detail || "Failed")),
        chat.check ? checked("Last check", chat.check) : null,
        there,
      ])
    })
  }
}