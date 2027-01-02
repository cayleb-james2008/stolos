// Stolos inside OpenCode: a side panel, short lists on the start screen, and under an answer what he said no to and the
// button "Say what is wrong".
import plugin from "@opencode/plugin"
import { goesAlong } from "./along"
import { columnOnce } from "./column"
import { createData } from "./data"
import { homeView } from "./home"
import { steady } from "./bits"
import { panelView } from "./panel"
import { answerView } from "./extras"
import { keepUnsent } from "./unsent"

/** So many runs of Stolos can be found from here. */
const FINDS = 15

export default plugin.defineWindow((ctx: any) => {
  const Layout = ctx.GetService("Layout")
  const data = createData(ctx)
  const Sessions = ctx.GetService("Sessions")
  const Store = ctx.GetService("Store")
  const fit = columnOnce(Layout, Store.SessionValue("sized", false), () => Sessions.Routed()?.id, (seconds, then) => task.delay(seconds, then))
  const along = goesAlong(Layout, "main", { shut: Store.SessionValue("shut", false), had: Store.SessionValue("had", false) })
  ctx.GetService("App").RouteChanged.Connect(() => along(Sessions.Routed()?.id))
  ctx.AddPanel({ id: "main", title: "Stolos", icon: "checklist", launcher: true, width: 360, render: steady("panel", panelView(ctx, data, fit)) })
  ctx.AddCommand({
    id: "open",
    title: "Stolos: show or hide the panel",
    bind: "mod+shift+h",
    requiresSession: true,
    run: () => Layout.TogglePanel("main"),
  })

  ctx.AddCommand({
    id: "there",
    title: "Stolos: open this chat there",
    requiresSession: true,
    run: () => {
      const id = Sessions.Routed()?.id
      if (id) data.openInStolos(id)
    },
  })

  // A run that another service does opens in Stolos. Ctrl+P finds it by its name all the same.
  const known = new Set<string>()
  data.changed.Connect(() => {
    for (const run of data.runs().slice(0, FINDS)) {
      if (known.has(run.id) || known.size >= 2 * FINDS) continue
      known.add(run.id)
      ctx.AddCommand({ id: `run-${known.size}`, title: `Stolos: ${run.title}`, run: () => data.openInStolos(run.id) })
    }
  })

  const lists = steady("start", homeView(ctx, data))
  ctx.AddSlot({ id: "home", at: "home.main", render: lists })
  ctx.AddSlot({ id: "start", at: "new-session.composer.after", render: lists })
  const noteWords = keepUnsent(ctx)
  ctx.AddSlot({
    id: "unsent",
    at: "composer.before",
    render: (_view: any, props: any) => {
      noteWords(props.sessionId)
      return null
    },
  })
  ctx.AddSlot({ id: "answer", at: "session.message.footer", render: steady("answer", answerView(ctx, data)) })
})
