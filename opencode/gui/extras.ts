// The line above the message box, and the "Not right" button under a reply.
import ui from "@opencode/ui"
import type { Data } from "./data"

export function stripView(data: Data, open: (sessionId: string) => void) {
  return (view: any, props: any) => {
    const id: string | undefined = props.sessionId
    const chat = id ? data.chat(id) : undefined
    return view.Memo("strip", `${id}:${data.version()}`, () => {
      const count = chat?.helpers.length ?? 0
      if (!id || !chat || !count) return null
      const done = chat.ticks.filter((t) => t.done).length
      const line = `${count} ${count === 1 ? "helper" : "helpers"} working` + (chat.ticks.length ? ` · ${done} of ${chat.ticks.length} done` : "")
      return ui.row({ w: "full", px: 4, pb: 6 }, [
        ui.row(
          {
            px: 8, py: 3, gap: 6, radius: 6, align: "center", cursor: "pointer", role: "button", label: `${line}. Open Stolos`,
            hover: "surface-hover", onPress: view.Handler(() => open(id)),
          },
          [ui.text(line, { size: 12, color: "text-weak", tabular: true })],
        ),
      ])
    })
  }
}

export function notRight(ctx: any) {
  const Composer = ctx.GetService("Composer")

  // Straight into the message box, cursor at the end: he says the rest and sends. No window that can lose his words.
  function ask() {
    const already = Composer.Text().trimEnd()
    // Pressed twice, it stands there once.
    const text = /(^|\n)Not right:$/.test(already) ? `${already} ` : already ? `${already}\nNot right: ` : "Not right: "
    Composer.SetText(text)
    Composer.Focus()
    Composer.SetSelection(text.length, text.length)
  }

  return (view: any, props: any) =>
    view.Memo("not-right", `${props.messageId}:${props.completed}`, () =>
      props.completed
        ? ui.row({ w: "full", justify: "start", mx: -8 }, [
            ui.row({ px: 8, py: 3, radius: 6, align: "center", cursor: "pointer", role: "button", label: "Not right", hover: "surface-hover", onPress: view.Handler(ask) }, [
              ui.text("Not right", { size: 12, color: "text-weak" }),
            ]),
          ])
        : null,
    )
}
