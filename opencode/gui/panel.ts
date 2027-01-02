// The side panel: how this chat stands and who works on it, what it looks like now, how far it is, what his other
// chats do, and how full his plans are. Most wanted first.
import ui from "@opencode/ui"
import { card, createSoldiers, heading } from "./bits"
import { crewCard } from "./crew"
import { createPictures } from "./pictures"
import { checkLines, others, plans, progress } from "./rest"
import type { Chat, Data } from "./data"

/** What a helper or the chat wants to change, as far as he has to see it to say yes. */
const wishes = (chat: Chat) =>
  chat.wants.map((w) =>
    card([
      heading(`It wants to change ${w.file}`),
      ...w.lines.map((l) => ui.text(l, { size: 11, mono: true, wrap: true, maxLines: 3, w: "full", color: (l.startsWith("+") ? "status-success" : "status-danger") as any })),
    ], { pad: 12, gap: 4, border: "status-warning" }),
  )

/** `fit`: told of the chat the panel stands beside, however it was opened there. */
export function panelView(ctx: any, data: Data, fit: (id?: string) => void) {
  const Tabs = ctx.GetService("Tabs")
  const soldier = createSoldiers(ctx), pictures = createPictures(ctx, () => data.changed.Fire())
  const open = (sessionId: string) => Tabs.Open({ sessionId, focus: true })
  let all = false
  const turn = () => {
    all = !all
    data.changed.Fire()
  }

  return (view: any, props: any) => {
    fit(props.sessionId)
    const chat = data.chat(props.sessionId), shots = pictures.take(chat ? data.pictures(chat.root) : [])
    return view.Memo("panel", `${props.sessionId}:${data.version()}:${all}:${pictures.version(shots)}`, () => {
      const page = (children: any[]) => ui.col({ w: "full", h: "full", pad: 16, gap: 22, fill: "bg-base", scrollY: true, key: "stolos-panel" }, children)
      if (!chat) return page([ui.shimmer("Looking…", { size: 13, color: "text-weak" })])
      return page([
        ...wishes(chat),
        crewCard(view, chat, soldier, open),
        pictures.view(shots),
        progress(view, chat, all, turn),
        checkLines(chat),
        others(view, data.others(chat.root), (row) => (row.stolos ? data.openInStolos(row.id) : open(row.id))),
        plans(data.plans()),
        data.stolos()
          ? ui.row({ w: "full", justify: "start", mx: -8 }, [ui.button({ text: "Open this chat in Stolos", variant: "ghost", size: "small", onPress: view.Handler(() => data.openInStolos(props.sessionId)) })])
          : null,
      ])
    })
  }
}