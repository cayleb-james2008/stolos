// The panel goes along from chat to chat, as the side does in Stolos. In a chat he closed it in it stays closed until he
// opens it there, and another panel he has open in a chat is left alone.

type Kept = { Get(id: string): boolean; Set(id: string, value: boolean): void }
type Layout = { PanelState(panel: string, id: string): string; RegionOpen(id: string): boolean; Narrow(): boolean; OpenPanel(panel: string): void }

/** `shut`: he closed it there. `had`: it was there when he was in that chat. `opened` is told where it was opened. */
export function goesAlong(layout: Layout, panel: string, { shut, had }: { shut: Kept; had: Kept }, opened: (id: string) => void) {
  let at: string | undefined
  /** He is in chat `to` now; on the start screen or in the settings there is none. */
  return (to: string | undefined): void => {
    const from = at
    if (!to || to === from) return
    at = to
    if (!from) return
    const shows = layout.PanelState(panel, from) === "visible"
    if (shows || had.Get(from)) shut.Set(from, !shows && !layout.RegionOpen(from))
    if (shows) had.Set(from, true)
    if (!shows || shut.Get(to) || layout.RegionOpen(to) || layout.Narrow()) return
    had.Set(to, true)
    layout.OpenPanel(panel)
    opened(to)
  }
}