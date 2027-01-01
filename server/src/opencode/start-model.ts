// What a new chat begins with: the model he used last in a chat here, or picked since.
import type { Store } from "../store.ts";

type Choice = { model?: string; effort?: string };
type Used = { model: string; effort?: string; at: number };

const plain = ({ model, effort }: Choice): Choice => ({ ...(model ? { model } : {}), ...(effort ? { effort } : {}) });

export class StartModel {
  private store: Store;
  private his: (id: string) => boolean;
  private usual: () => string | undefined;
  private picked: Used | null = null;
  private told = "";

  /** `his`: a chat he has looked at. `usual`: what OpenCode itself would take. */
  constructor(store: Store, his: (id: string) => boolean, usual: () => string | undefined) {
    this.store = store;
    this.his = his;
    this.usual = usual;
  }

  /** The models of the chats he used last, newest first. */
  used(): Used[] {
    return this.store.listSessions().filter((s) => s.inOpenCode && s.turns && s.model && this.his(s.id)).map((s) => ({ model: s.model!, effort: s.effort, at: s.updatedAt }));
  }
  pick(choice: Choice & { model: string }): void {
    this.picked = { ...choice, at: Date.now() };
  }
  now(): Choice {
    const [used] = this.used();
    return plain((this.picked && this.picked.at > (used?.at ?? 0) ? this.picked : used) ?? this.store.state.settings?.model ?? { model: this.usual() });
  }
  /** Another one than when this was asked last: the message box of a run not yet begun names it. */
  moved(): boolean {
    const now = JSON.stringify(this.now()), moved = this.told !== "" && now !== this.told;
    this.told = now;
    return moved;
  }
}