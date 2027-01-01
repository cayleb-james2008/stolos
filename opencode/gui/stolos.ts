// What only the Stolos on this computer knows: its own runs, and how full his plans are. Asked through the server half.
import type { Run } from "./parse"
import type { Plan } from "./side"

/** His plans are asked for this often, in seconds, while a screen of ours shows. */
const PLANS_S = 60, AGAIN_S = 3
/** Stolos's own runs give no sign here, so it is asked this often, in seconds, while the start screen shows. */
const RUNS_S = 15

export function createStolos(ctx: any, screen: () => { visible: boolean; sessionId?: string }, changed: () => void) {
  const Server = ctx.GetService("Server")
  let runs: { there: boolean; runs: Run[] } = { there: false, runs: [] }
  let plans: Plan[] = []

  async function ask(method: string): Promise<any> {
    const res = await Server.RpcAsync("stolos", method, {})
    return res.ok ? (res.json?.output ?? res.json) : null
  }
  async function askRuns() {
    const said = await ask("runs")
    if (!said || JSON.stringify(said) === JSON.stringify(runs)) return
    runs = { there: said.there === true, runs: said.runs ?? [] }
    changed()
  }
  /** While Stolos does not answer, what it said last stays. Right after an update the server half can still be the old one,
   *  which knows nothing of plans: it is asked again soon, a few times. */
  async function askPlans(tries = 5): Promise<void> {
    const said = await ask("plans")
    if (!said && tries) return void task.delay(AGAIN_S, () => askPlans(tries - 1).catch(() => {}))
    if (!said?.plans?.length || JSON.stringify(said.plans) === JSON.stringify(plans)) return
    plans = said.plans
    changed()
  }
  function every(seconds: number, when: () => boolean, what: () => Promise<void>) {
    task.delay(seconds, async () => {
      try {
        if (when() && Server.IsLive()) await what()
      } catch {
        // asked again in a moment
      }
      every(seconds, when, what)
    })
  }
  every(RUNS_S, () => screen().visible && !screen().sessionId, askRuns)
  every(PLANS_S, () => screen().visible, () => askPlans())

  return {
    look: () => {
      task.spawn(() => askRuns().catch(() => {}))
      if (!plans.length) task.spawn(() => askPlans().catch(() => {}))
    },
    there: () => runs.there,
    runs: () => runs.runs,
    plans: () => plans,
    open: (run: string) => task.spawn(() => Server.RpcAsync("stolos", "open", { run }).catch(() => {})),
  }
}