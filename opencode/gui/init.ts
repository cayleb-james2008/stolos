// Stolos inside OpenCode: a side panel, short lists on the start screen, one quiet line above the message box while a
// chat with a run page works, and under an answer what he said no to and the button "Say what is wrong".
import plugin from "@opencode/plugin"
import { createData } from "./data"
import { homeView } from "./home"
import { panelView, steady } from "./panel"
import { answerView, stripView } from "./extras"
import { keepUnsent } from "./unsent"

/** So many runs of Stolos can be found from here. */
const FINDS = 15

export default plugin.defineWindow((ctx: any) => {
  const Layout = ctx.GetService("Layout")
  const data = createData(ctx)
  // The app opens a chat's side panel very wide. Ask for a column once per chat; after that the width is his.
  const sized = ctx.GetService("Store").SessionValue("sized", false)
  const Sessions = ctx.GetService("Sessions")
  const fit = (id?: string) => {
    if (!id || sized.Get(id)) return
    sized.Set(id, true)
    task.delay(0.1, () => Layout.ResizeSide(400))
  }
  const open = (sessionId: string) => {
    Layout.OpenPanel("main", { sessionId })
    fit(sessionId)
  }

  ctx.AddPanel({ id: "main", title: "Stolos", icon: "checklist", launcher: true, width: 360, render: steady("panel", panelView(ctx, data)) })
  ctx.AddCommand({
    id: "open",
    title: "Stolos: show or hide the panel",
    bind: "mod+shift+h",
    requiresSession: true,
    run: () => {
      Layout.TogglePanel("main")
      fit(Sessions.Routed()?.id)
    },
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
  const strip = steady("line", stripView(data, open)), noteWords = keepUnsent(ctx)
  ctx.AddSlot({
    id: "strip",
    at: "composer.before",
    render: (view: any, props: any) => {
      noteWords(props.sessionId)
      return strip(view, props)
    },
  })
  ctx.AddSlot({ id: "answer", at: "session.message.footer", render: steady("answer", answerView(ctx, data)) })
})
