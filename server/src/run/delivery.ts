import type { Agent } from "./agent.ts";
import { loginRanOut, SIGNED_OUT } from "./login.ts";
import type { Block } from "./turn.ts";

export type LimitHooks = {
  /** Practice runs never switch. */
  practice: () => boolean;
  /** Whether the agent already did something in this turn. */
  worked: () => boolean;
  /** Switches to the next model not tried in this turn, or says there is none. */
  switchModel: (tried: Set<string>, line: string) => Promise<boolean>;
};

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms).unref());

/** The messages of one run on their way to fx, and what came back instead of an answer. */
export class Delivery {
  /** Why the model service ended this turn. */
  refused: { line: string; limit: boolean } | null = null;
  /** Steering messages fx has not yet taken or refused. */
  steers: Promise<void>[] = [];
  private sending: Promise<unknown> = Promise.resolve();
  private resent = false;
  private tried = new Set<string>();
  private agent: Agent;
  private needsLogin: () => boolean;
  private steerMs: number;
  private limit: LimitHooks;

  constructor(agent: Agent, steerMs: number, needsLogin: () => boolean, limit: LimitHooks) {
    this.agent = agent;
    this.steerMs = steerMs;
    this.needsLogin = needsLogin;
    this.limit = limit;
  }

  newTurn(): void {
    this.refused = null;
    this.resent = false;
    this.tried.clear();
  }

  /** A prompt to fx. A ChatGPT run renews its login first, and once more if fx still finds it run out. */
  async send(blocks: Block[], stop: AbortSignal, left: () => void): Promise<any> {
    const chatgpt = this.needsLogin();
    if (chatgpt) await this.agent.login();
    // Stopped while the sign-in was renewed: the turn is over, so nothing may reach fx.
    if (stop.aborted) return undefined;
    let failed: Error | null = null;
    const result = await this.deliver(blocks, left).catch((err: Error) => void (failed = err));
    const said = (failed as Error | null)?.message ?? this.refused?.line ?? "";
    if (chatgpt && !stop.aborted && loginRanOut(said)) {
      this.refused = null;
      if (this.resent) throw new Error(SIGNED_OUT);
      this.resent = true;
      await this.agent.login(true);
      await this.agent.close();
      await this.agent.ensure();
      return this.send(blocks, stop, left);
    }
    // A plan that is used up goes on with another model in the same turn, when there is one.
    if (!stop.aborted && !failed && this.refused?.limit && !this.limit.practice()) {
      const line = this.refused.line;
      if (await this.limit.switchModel(this.tried, line)) {
        this.refused = null;
        const worked = this.limit.worked();
        // Another engine has not seen any of it, not even the request.
        const story = this.agent.story(worked);
        const next = worked ? [{ type: "text", text: "The model was changed. Go on where you stopped." }] : blocks;
        return this.send(story ? [{ type: "text", text: story }, ...next] : next, stop, left);
      }
    }
    if (failed) throw failed;
    return result ?? undefined;
  }

  private async deliver(blocks: Block[], left: () => void) {
    const engine = this.agent.engine;
    if (!engine?.alive) throw new Error("The engine disconnected.");
    const sent = engine.prompt(blocks);
    left();
    // One that went down with the message may not have kept it.
    this.sending = sent.catch(() => {}).then(() => engine.alive && this.agent.told());
    const result = await sent;
    // A steering message that fx refused must be queued before the turn moves on.
    await this.steered();
    return result;
  }

  /** Every steering message has been taken or refused. */
  async steered(): Promise<void> {
    if (this.steers.length) await Promise.race([Promise.all(this.steers.splice(0)), pause(this.steerMs)]);
  }

  /** Ask fx to stop. False when it did not answer in time and has to be closed. */
  async cancel(graceMs: number): Promise<boolean> {
    const engine = this.agent.engine;
    if (!engine?.alive) return true;
    engine.cancel();
    return Promise.race([this.sending.then(() => true), pause(graceMs).then(() => false)]);
  }
}
