// Small pieces the views of the panel are made of.
import ui from "@opencode/ui"
import { soldierPixels } from "./soldiers"

/** A view that fails draws nothing this once. The app would leave out for good one that throws. */
export const steady = (name: string, render: (view: any, props: any) => any) => (view: any, props: any) => {
  try {
    return render(view, props)
  } catch (error) {
    console.warn(`stolos: ${name} could not be drawn`, String(error))
    return null
  }
}

export const heading = (text: string, aside = "") =>
  ui.row({ w: "full", gap: 8, align: "center" }, [
    ui.text(text, { size: 12, weight: "semibold", color: "text-base", grow: 1, truncate: true }),
    aside ? ui.text(aside, { size: 12, color: "text-weak", tabular: true }) : null,
  ])

export const card = (children: any[], more: object = {}) =>
  ui.col({ w: "full", radius: 10, fill: "surface-1", border: "border-weak", borderWidth: 1, ...more }, children)

export const hairline = () => ui.box({ w: "full", h: 1, fill: "border-weak" }, [])

/** A row that opens something. */
export const pressRow = (view: any, key: string, label: string, onPress: () => void, children: any[], more: object = {}) =>
  ui.row({ key, w: "full", gap: 10, align: "center", radius: 8, cursor: "pointer", hover: "surface-hover", role: "button", label, onPress: view.Handler(onPress), ...more }, children)

/** The soldiers, each drawn once. Who works bobs a little. */
export function createSoldiers(ctx: any) {
  const Images = ctx.GetService("Images")
  const drawn = new Map<string, any>()
  return (name: string, role: string, size: number, works: boolean) => {
    const key = role + ":" + name
    if (!drawn.has(key)) {
      const { pixels, size: px } = soldierPixels(name, role)
      drawn.set(key, Images.FromRgba(pixels, px, px))
    }
    const image = drawn.get(key)
    return ui.box({ w: size, h: size, ...(works ? { loop: "slide:0.9:0:-0.07" } : {}) }, image ? [ui.image({ image, w: size, h: size, fit: "contain", role: "img", label: name })] : [])
  }
}
export type Soldiers = ReturnType<typeof createSoldiers>