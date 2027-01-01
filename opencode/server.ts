// The server half: what a window plugin may not do itself. It hands over the one run page that names a chat (it takes a
// chat id only, never a path, and writes nothing), asks the Stolos on this computer for its runs and how full his plans are, and opens Stolos.
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { runsOf } from "./gui/parse.ts"
import { plansOf } from "./gui/side.ts"
import { createPages } from "./pages.ts"

const text = { type: "string" }
const only = (name: string) => ({ type: "object", properties: { [name]: text }, required: [name], additionalProperties: false })
const nothing = { type: "object", properties: {}, additionalProperties: false }
const runs = { type: "object", properties: { there: { type: "boolean" }, runs: { type: "array", items: { type: "object" } } }, required: ["there", "runs"] }
const plans = { type: "object", properties: { plans: { type: "array", items: { type: "object" } } }, required: ["plans"] }
const RUN = /^[A-Za-z0-9_-]{4,80}$/

export default {
  id: "stolos",
  async setup(ctx: any) {
    const dir: string = ctx.options?.runs ?? join(homedir(), "Work", "vault", "runs")
    const port = Number(ctx.options?.port ?? 4780)
    const launcher = [join(import.meta.dirname, "..", "bin", "fleet-ide"), join(homedir(), ".local", "bin", "fleet-ide")].find(existsSync)
    const pageFor = createPages(() => dir)

    /** What Stolos says, and null while it is closed. It asks his plans' own servers how full they are, which takes a moment. */
    const ask = (what: string, ms: number): Promise<unknown> =>
      fetch(`http://127.0.0.1:${port}/api/${what}`, { signal: AbortSignal.timeout(ms) }).then((res) => (res.ok ? res.json() : null), () => null)

    function open(run: string): void {
      if (!launcher || !RUN.test(run)) return
      spawn(launcher, ["run", run], { detached: true, stdio: "ignore", env: { ...process.env, FLEET_IDE_PORT: String(port) } }).on("error", () => {}).unref()
    }

    await ctx.rpc.register(
      {
        id: "stolos",
        methods: { plans: { input: nothing, output: plans }, page: { input: only("session"), output: only("text") }, runs: { input: nothing, output: runs }, open: { input: only("run"), output: nothing } },
        events: {},
      },
      {
        page: async (input: { session: string }) => ({ text: await pageFor(input.session) }),
        runs: async () => ({ there: Boolean(launcher), runs: runsOf(await ask("state", 2000)) }),
        plans: async () => ({ plans: plansOf(await ask("connections", 15_000)) }),
        open: async (input: { run: string }) => (open(input.run), {}),
      },
    )
  },
}
