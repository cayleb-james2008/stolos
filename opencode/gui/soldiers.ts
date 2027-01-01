// One soldier per helper, drawn on a grid of 14. The rank comes from its role, the cloak colour from its name, so a helper
// looks the same in Stolos and in OpenCode.
import { SPRITE_ROWS } from "./sprites.ts"

export type AgentRank = "commander" | "knight" | "sentinel" | "scout" | "tactician"

export function inferRank(name: string, role?: string): AgentRank {
  const combined = `${role || ""} ${name || ""}`.toLowerCase()
  if (/(?:commander|coordinator|coord|director|lead|architect|captain|chief)/.test(combined)) return "commander"
  if (/(?:sentinel|verif|audit|security|guard|grader|reviewer|tester)/.test(combined)) return "sentinel"
  if (/(?:tactician|harness|radar|rsi|planner|strateg|scholar|analyst)/.test(combined)) return "tactician"
  if (/(?:scout|monitor|narrator|research|explor|watch|recon)/.test(combined)) return "scout"
  return "knight"
}

const CLOAKS = ["#4f46e5", "#0284c7", "#0d9488", "#16a34a", "#d97706", "#dc2626", "#7c3aed", "#db2777", "#2563eb", "#65a30d"]

function cloakOf(name: string): string {
  let hash = 0
  for (const c of name || "unit") hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return CLOAKS[hash % CLOAKS.length]!
}

function shade(hex: string, factor: number): string {
  const v = parseInt(hex.slice(1), 16)
  const part = (shift: number) => Math.min(255, Math.max(0, Math.round(((v >> shift) & 255) * factor))).toString(16).padStart(2, "0")
  return `#${part(16)}${part(8)}${part(0)}`
}

/** The colour of each letter of the grid, for one soldier. */
export function paletteOf(name: string, rank: AgentRank): Record<string, string> {
  const cloak = cloakOf(name)
  return {
    c: cloak, d: shade(cloak, 0.52), a: rank === "commander" ? "#fbbf24" : shade(cloak, 1.35),
    g: "#fbbf24", G: "#b45309", s: "#b9c2d0", m: "#64748b", f: "#f6d7bd", e: "#16131c",
    r: "#fef3c7", w: "#d97706", p: "#34d399", h: "#94a3b8", k: "#475569",
  }
}

/** The soldier as plain pixels, each point of the grid `scale` pixels wide: no edge of it is ever soft. */
export function soldierPixels(name: string, role: string, scale = 4): { pixels: Uint8Array; size: number } {
  const rank = inferRank(name, role), palette = paletteOf(name, rank), rows = SPRITE_ROWS[rank]
  const size = 14 * scale, pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = rows[Math.floor(y / scale)]?.[Math.floor(x / scale)] ?? "."
      const hex = palette[cell]
      if (!hex) continue
      const v = parseInt(hex.slice(1), 16), at = (y * size + x) * 4
      pixels[at] = v >> 16
      pixels[at + 1] = (v >> 8) & 255
      pixels[at + 2] = v & 255
      pixels[at + 3] = 255
    }
  }
  return { pixels, size }
}