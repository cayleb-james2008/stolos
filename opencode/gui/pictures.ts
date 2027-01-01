// What it looks like now: the newest picture of the chat large, the ones before it small. A press opens the app's own viewer.
import ui from "@opencode/ui"
import { heading } from "./bits"
import { moment, type Picture } from "./side"

const LARGE = 1600
const SMALL = 240
const ROW = 4

type Shot = Picture & { image: any; state: string }

export function createPictures(ctx: any, draw: () => void) {
  const Images = ctx.GetService("Images"), Dialog = ctx.GetService("Dialog")
  let open = false, round = 0
  /** The app's viewer throws a picture away as it closes, and the panel would stay blank there: it is asked for again at
   *  once, and when the viewer has faded out. Asked inside the view, which is then drawn when a dialog opens or closes. */
  function afterViewer(): void {
    const now = Boolean(Dialog.AnyOpen())
    if (open && !now) for (const ms of [0, 300, 1000]) setTimeout(() => (round++, draw()), ms)
    open = now
  }
  const at = (p: Picture, size: number): Shot => {
    const image = Images.Load(p.src, { maxSize: size })
    return { ...p, image, state: JSON.stringify(Images.State(image)) }
  }
  const shown = (p: Shot, more: object) =>
    ui.image({ key: p.key, image: p.image, fit: "contain", placeholder: "surface-1", preview: true, label: p.name, help: p.name, cursor: "pointer", ...more })
  const frame = (child: any, more: object) => ui.box({ radius: 10, fill: "surface-1", border: "border-weak", borderWidth: 1, align: "center", justify: "center", ...more }, [child])

  return {
    /** The ones to show. They are decoded beside the screen, so this is asked outside of a memo and is part of its version. */
    take(list: Picture[]): Shot[] {
      afterViewer()
      return list.slice(0, ROW + 1).map((p, i) => at(p, i ? SMALL : LARGE)).filter((p) => !/fail|error/i.test(p.state))
    },
    version: (shots: Shot[]): string => round + shots.map((s) => s.key + s.state).join(),
    view([newest, ...small]: Shot[]) {
      if (!newest) return null
      return ui.col({ w: "full", gap: 8 }, [
        heading("Latest pictures", newest.at ? moment(newest.at, Date.now()) : ""),
        frame(shown(newest, { w: "full", h: 196, radius: 6 }), { w: "full", h: 208, pad: 6 }),
        small.length
          ? ui.row({ w: "full", gap: 8 }, [
              ...small.map((p) => frame(shown(p, { w: "full", h: 50, radius: 5 }), { grow: 1, h: 58, pad: 4, key: "small-" + p.key })),
              ...Array.from({ length: ROW - small.length }, () => ui.box({ grow: 1, h: 58, pad: 4 }, [])),
            ])
          : null,
      ])
    },
  }
}