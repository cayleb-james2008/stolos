// Stolos inside OpenCode: a side panel, three short lists on the start screen, one quiet line above the
// message box while helpers work, and a "Not right" button under a reply.
import plugin from "@opencode/plugin"
import { createData } from "./data"
import { homeView } from "./home"
import { panelView } from "./panel"
import { notRight, stripView } from "./extras"

export default plugin.defineWindow((ctx: any) => {
  const Layout = ctx.GetService("Layout")
  const data = createData(ctx)
  // The app opens a chat's side panel very wide. Ask for a column once per chat; after that the width is his.
  const sized = ctx.GetService("Store").SessionValue("sized", false)
  const Sessions = ctx.GetService("Sessions")
  const open = (sessionId?: string) => {
    Layout.OpenPanel("main", sessionId ? { sessionId } : undefined)
    const id = sessionId ?? Sessions.Routed()?.id
    if (!id || sized.Get(id)) return
    sized.Set(id, true)
    task.delay(0.1, () => Layout.ResizeSide(400))
  }

  ctx.AddPanel({ id: "main", title: "Stolos", icon: "checklist", launcher: true, width: 360, render: panelView(ctx, data) })
  ctx.AddCommand({
    id: "open",
    title: "Stolos: open panel",
    bind: "mod+shift+h",
    requiresSession: true,
    run: () => open(),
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

  const lists = homeView(ctx, data)
  ctx.AddSlot({ id: "home", at: "home.main", render: lists })
  ctx.AddSlot({ id: "start", at: "new-session.composer.after", render: lists })
  ctx.AddSlot({ id: "strip", at: "composer.before", render: stripView(data, open) })
  ctx.AddSlot({ id: "not-right", at: "session.message.footer", render: notRight(ctx) })
})
