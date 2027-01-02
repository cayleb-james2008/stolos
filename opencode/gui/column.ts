// The app opens a chat's side panel very wide, two thirds of the window. It is asked for a column once per chat; after that
// the width is his. A window too narrow for a column gives what there is and forgets what was asked, so the panel would take
// its two thirds as soon as the window is wide again: then, and only then, it is asked once more.

type Kept = { Get(id: string): boolean; Set(id: string, value: boolean): void }
type Layout = { RegionOpen(id: string): boolean; SideWidth(): number; ResizeSide(width: number): void }

const COLUMN = 400
const NEAR = 20
/** The panel has a width only once it is open, and that takes the app a moment. */
const TRIES = 15
const SOON_S = 0.1, LATER_S = 0.3

/** `here`: the chat on the screen. What it returns is told of a chat whenever the panel is drawn beside it. */
export function columnOnce(layout: Layout, sized: Kept, here: () => string | undefined, later: (seconds: number, then: () => void) => void) {
  let at: string | undefined
  return (id?: string): void => {
    if (!id || id === at || sized.Get(id)) return
    at = id
    let tries = TRIES
    const look = (): void => {
      if (at !== id) return
      const open = layout.RegionOpen(id), width = open ? layout.SideWidth() : 0, soon = tries-- > 0
      if (here() !== id || (!open && !soon)) return void (at = undefined)
      if (Math.abs(width - COLUMN) <= NEAR) {
        sized.Set(id, true)
        return void (at = undefined)
      }
      // Later on a smaller width can be his own doing.
      if (open && (soon || width > COLUMN)) layout.ResizeSide(COLUMN)
      later(soon ? SOON_S : LATER_S, look)
    }
    later(SOON_S, look)
  }
}