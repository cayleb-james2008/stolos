// The side panel: what was asked, who is working, what was last checked.
import ui from "@opencode/ui"
import { lasted, type Check } from "./parse"
import type { Data } from "./data"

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
  running: ["Still running", "text-weak"],
  ran: ["Ran", "text-weak"],
}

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
      if (!chat.ticks.length && !chat.helpers.length && !chat.check) {
        return page([ui.text("Nothing to track yet. When work gets going, it shows up here.", { size: 13, color: "text-weak", wrap: true }), there])
      }

      // Unfinished items first: they are what he is still waiting for.
      const ordered = [...chat.ticks].sort((a, b) => Number(a.done) - Number(b.done))
      const rows = all ? ordered : ordered.slice(0, SHOWN)
      const done = chat.ticks.filter((t) => t.done).length

      return page([
        chat.ticks.length
          ? ui.col({ w: "full", gap: 8 }, [
              heading("What you asked for", `${done} of ${chat.ticks.length}`),
              ...rows.map((tick) =>
                ui.row({ w: "full", gap: 8, align: "start" }, [
                  ui.icon(tick.done ? "circle-check" : "dash", { size: 14, color: tick.done ? "status-success" : "icon-weaker" }),
                  ui.text(tick.text, { grow: 1, size: 13, wrap: true, maxLines: all ? 6 : 2, color: tick.done ? "text-weak" : "text-strong" }),
                ]),
              ),
              ordered.length > SHOWN
                ? ui.button({
                    text: all ? "Show less" : `Show all ${ordered.length}`,
                    variant: "ghost",
                    size: "small",
                    onPress: view.Handler(() => {
                      all = !all
                      data.changed.Fire()
                    }),
                  })
                : null,
            ])
          : null,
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
        chat.check
          ? ui.col({ w: "full", gap: 4 }, [
              heading("Last check"),
              ui.text(VERDICT[chat.check.verdict][0], { size: 13, weight: "medium", color: VERDICT[chat.check.verdict][1] as any }),
              chat.check.detail ? ui.text(chat.check.detail, { size: 12, wrap: true, maxLines: 2, w: "full" }) : null,
              ui.text(chat.check.command, { size: 11, mono: true, color: "text-weak", truncate: true, w: "full" }),
            ])
          : null,
        there,
      ])
    })
  }
}
