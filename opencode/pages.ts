// The run page that names a chat: what he asked for, one box for each thing. It is read from his notes and never written.
import { readdir, readFile, stat } from "node:fs/promises"
import { join } from "node:path"
import { runPageSession } from "./gui/parse.ts"

/** The text of a chat's page, or nothing when none names it. `folder` is where his run pages are. */
export function createPages(folder: () => string | null): (chat: string) => Promise<string> {
  const pages = new Map<string, { modified: number; session: string | null }>()
  return async (chat) => {
    const dir = folder()
    const names = dir ? await readdir(dir).catch(() => [] as string[]) : []
    for (const name of names.filter((n) => n.endsWith(".md"))) {
      const path = join(dir!, name)
      try {
        const { mtimeMs } = await stat(path)
        let known = pages.get(path)
        if (!known || known.modified !== mtimeMs) {
          known = { modified: mtimeMs, session: runPageSession(await readFile(path, "utf8")) }
          pages.set(path, known)
        }
        if (known.session === chat) return await readFile(path, "utf8")
      } catch {
        // A page that vanished or cannot be read is not this chat's page.
      }
    }
    return ""
  }
}
