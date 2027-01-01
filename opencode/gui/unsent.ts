// Words he had typed in a chat and not sent are gone with the chat when it is removed, here or in Stolos. They come back in
// the message box of a new chat.

/** The app gives every plugin this clock. */
declare const task: { delay(seconds: number, then: () => void): void }

/** Gives what the place above the message box calls each time it is drawn, which is after every letter. */
export function keepUnsent(ctx: any): (sessionId?: string) => void {
  const Composer = ctx.GetService("Composer")
  const App = ctx.GetService("App")
  const Toast = ctx.GetService("Toast")
  const typed = new Map<string, string>()
  let back = ""

  const give = () => {
    if (!back || App.Route().kind !== "draft" || Composer.Text()) return
    Composer.SetText(back)
    back = ""
  }
  // The app has left the chat by the time this is heard.
  ctx.GetService("Server").OnEvent("session.deleted", { allServers: false }).Connect((event: any) => {
    const id = event.data?.sessionID
    const words = typed.get(id)?.trim()
    typed.delete(id)
    if (!words) return
    back = [back, words].filter(Boolean).join("\n\n")
    task.delay(0.1, () => {
      give()
      if (back) Toast.Info("That chat was removed. What you had not sent is kept for your next new chat.")
    })
  })
  App.RouteChanged.Connect(() => task.delay(0.1, give))

  return (sessionId) => {
    if (sessionId) typed.set(sessionId, Composer.Text())
  }
}
