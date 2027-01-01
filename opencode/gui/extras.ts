// What stands under an answer: what he said no to in it, and the button to say what is wrong with the newest one.
import ui from "@opencode/ui"
import { sayWrong } from "./words"
import type { Data } from "./data"

export function answerView(ctx: any, data: Data) {
  const Composer = ctx.GetService("Composer")
  const App = ctx.GetService("App")
  /** By chat, the last answer that has a footer. One given in parts, as helpers came back, has a footer for each part. */
  const newest = new Map<string, string>()

  // Straight into the message box, cursor at the end: he says the rest and sends. No window that can lose his words.
  function ask() {
    const text = sayWrong(Composer.Text())
    Composer.SetText(text)
    Composer.Focus()
    Composer.SetSelection(text.length, text.length)
  }

  return (view: any, props: any) => {
    const id: string | undefined = props.sessionId ?? App.Route().sessionId
    const chat = props.completed && id ? data.chat(id) : undefined
    if (chat && props.messageId > (newest.get(id!) ?? "")) newest.set(id!, props.messageId)
    // Only where it is about something: under the newest answer, once nobody works on it any more.
    const here = Boolean(chat && !chat.works && !chat.helpers.length && chat.last && props.messageId >= chat.last && newest.get(id!) === props.messageId)
    // The app writes of a change he refused that it was made.
    const noes = chat?.noes.find((n) => n.ids.includes(props.messageId))?.lines ?? []
    return view.Memo("answer", `${props.messageId}:${here}:${noes.join()}`, () =>
      here || noes.length
        ? ui.col({ w: "full", gap: 4 }, [
            ...noes.map((line) => ui.text(line, { size: 12, color: "text-weak", wrap: true, maxLines: 4, w: "full" })),
            here
              ? ui.row({ w: "full", justify: "start", mx: -8 }, [
                  ui.row({ px: 8, py: 3, radius: 6, align: "center", cursor: "pointer", role: "button", label: "Say what is wrong", hover: "surface-hover", onPress: view.Handler(ask) }, [
                    ui.text("Say what is wrong", { size: 12, color: "text-weak" }),
                  ]),
                ])
              : null,
          ])
        : null,
    )
  }
}