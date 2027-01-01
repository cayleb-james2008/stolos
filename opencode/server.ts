// The server half: what a window plugin may not do itself. It hands over the one run page that names a chat (it takes a
// chat id only, never a path, and writes nothing), asks the Stolos on this computer for its runs, and opens Stolos.
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { readdir, readFile, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { runPageSession, runsOf } from "./gui/parse.ts"

const text = { type: "string" }
const only = (name: string) => ({ type: "object", properties: { [name]: text }, required: [name], additionalProperties: false })
const nothing = { type: "object", properties: {}, additionalProperties: false }
const runs = { type: "object", properties: { there: { type: "boolean" }, runs: { type: "array", items: { type: "object" } } }, required: ["there", "runs"] }
const RUN = /^[A-Za-z0-9_-]{4,80}$/

export default {
  id: "stolos",
  async setup(ctx: any) {
    const dir: string = ctx.options?.runs ?? join(homedir(), "Work", "vault", "runs")
    const port = Number(ctx.options?.port ?? 4780)
    const launcher = [join(import.meta.dirname, "..", "bin", "fleet-ide"), join(homedir(), ".local", "bin", "fleet-ide")].find(existsSync)
    const pages = new Map<string, { modified: number; session: string | null }>()

    async function pageFor(sessionId: string): Promise<string> {
      const names = await readdir(dir).catch(() => [] as string[])
      for (const name of names.filter((n) => n.endsWith(".md"))) {
        const path = join(dir, name)
        try {
          const { mtimeMs } = await stat(path)
          let known = pages.get(path)
          if (!known || known.modified !== mtimeMs) {
            known = { modified: mtimeMs, session: runPageSession(await readFile(path, "utf8")) }
            pages.set(path, known)
          }
          if (known.session === sessionId) return await readFile(path, "utf8")
        } catch {
          // A page that vanished or cannot be read is not this chat's page.
        }
      }
      return ""
    }

    /** The runs that are in Stolos only. None while it is closed. */
    async function stolosRuns() {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/api/state`, { signal: AbortSignal.timeout(2000) })
        return res.ok ? runsOf(await res.json()) : []
      } catch {
        return []
      }
    }

    function open(run: string): void {
      if (!launcher || !RUN.test(run)) return
      spawn(launcher, ["run", run], { detached: true, stdio: "ignore", env: { ...process.env, FLEET_IDE_PORT: String(port) } }).on("error", () => {}).unref()
    }

    await ctx.rpc.register(
      {
        id: "stolos",
        methods: { page: { input: only("session"), output: only("text") }, runs: { input: nothing, output: runs }, open: { input: only("run"), output: nothing } },
        events: {},
      },
      {
        page: async (input: { session: string }) => ({ text: await pageFor(input.session) }),
        runs: async () => ({ there: Boolean(launcher), runs: await stolosRuns() }),
        open: async (input: { run: string }) => (open(input.run), {}),
      },
    )
  },
}
