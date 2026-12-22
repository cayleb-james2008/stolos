import type { Agent } from "./agent.ts";
import { loginRanOut, SIGNED_OUT } from "./login.ts";
import type { Block } from "./turn.ts";

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms).unref());

/** The messages of one run on their way to fx, and what came back instead of an answer. */
export class Delivery {
  /** Why the model service ended this turn. */
  refused: { line: string; limit: boolean } | null = null;
  /** Steering messages fx has not yet taken or refused. */
  steers: Promise<void>[] = [];
  private sending: Promise<unknown> = Promise.resolve();
  private resent = false;
  private agent: Agent;
  private needsLogin: () => boolean;
  private steerMs: number;

  constructor(agent: Agent, steerMs: number, needsLogin: () => boolean) {
    this.agent = agent;
    this.steerMs = steerMs;
    this.needsLogin = needsLogin;
  }

  newTurn(): void {
    this.refused = null;
    this.resent = false;
  }

  /** A prompt to fx. A ChatGPT run renews its login first, and once more if fx still finds it run out. */
  async send(blocks: Block[], stop: AbortSignal): Promise<any> {
    const chatgpt = this.needsLogin();
    if (chatgpt) await this.agent.login();
    // Stopped while the sign-in was renewed: the turn is over, so nothing may reach fx.
    if (stop.aborted) return undefined;
    let failed: Error | null = null;
    const result = await this.deliver(blocks).catch((err: Error) => void (failed = err));
    const said = (failed as Error | null)?.message ?? this.refused?.line ?? "";
    if (chatgpt && !stop.aborted && loginRanOut(said)) {
      this.refused = null;
      if (this.resent) throw new Error(SIGNED_OUT);
      this.resent = true;
      await this.agent.login(true);
      await this.agent.close();
      await this.agent.ensure();
      return this.send(blocks, stop);
    }
    if (failed) throw failed;
    return result ?? undefined;
  }

  private async deliver(blocks: Block[]) {
    const engine = this.agent.engine;
    if (!engine?.alive) throw new Error("The engine disconnected.");
    const sent = engine.prompt(blocks);
    this.sending = sent.catch(() => {});
    const result = await sent;
    // A steering message that fx refused must be queued before the turn moves on.
    if (this.steers.length) await Promise.race([Promise.all(this.steers.splice(0)), pause(this.steerMs)]);
    return result;
  }

  /** Ask fx to stop. False when it did not answer in time and has to be closed. */
  async cancel(graceMs: number): Promise<boolean> {
    const engine = this.agent.engine;
    if (!engine?.alive) return true;
    engine.cancel();
    return Promise.race([this.sending.then(() => true), pause(graceMs).then(() => false)]);
  }
}
