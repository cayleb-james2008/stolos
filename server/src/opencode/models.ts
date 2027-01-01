// The models of his OpenCode for the picker: the ones he used last first, then his plans and the free ones, then a few
// of every other service.
import { rankOpencodeIds } from "../acp/adapters.ts";
import type { Model } from "../model-catalog.ts";
import type { OpenCodeService } from "./service.ts";
import { modelKey } from "./shapes.ts";

/** Shown on top, newest first. */
const LAST = 8;
const FRESH = 60_000;

export class Models {
  private service: OpenCodeService;
  private known: { at: number; models: any[]; providers: any[] } | null = null;
  private sizes = new Map<string, number>();
  /** The one OpenCode takes when none was picked. */
  usual: string | undefined;

  constructor(service: OpenCodeService) {
    this.service = service;
  }

  /** They are others now: asked for anew the next time. */
  forget(): void {
    this.known = null;
  }

  /** How much one can hold in memory. 0 while that is not known. */
  size(key: string | undefined): number {
    return this.sizes.get(key ?? "") ?? 0;
  }

  /** The effort he asked for, if this model knows it. */
  effort(key?: string, effort?: string): string | undefined {
    const model = this.known?.models.find((m) => modelKey(m) === key);
    return model && effort && !(model.variants ?? []).some((v: any) => v.id === effort) ? undefined : effort;
  }

  async list(used: string[]): Promise<Model[]> {
    let known = this.known;
    if (!known || Date.now() - known.at > FRESH) {
      const [models, providers, usual] = await Promise.all([this.service.call("GET", "model"), this.service.call("GET", "provider"), this.service.call("GET", "model/default").catch(() => null)]);
      known = { at: Date.now(), models: models.data, providers: providers.data };
      // In its first moments it has none yet. That is no list to keep.
      this.known = known.models.length ? known : null;
      this.usual = modelKey(usual?.data) ?? this.usual;
      for (const m of known.models) if (m.limit?.context) this.sizes.set(modelKey(m)!, m.limit.context);
    }
    const names = new Map(known.providers.map((p) => [String(p.id), String(p.name ?? p.id)]));
    const all = new Map<string, Model>();
    for (const m of known.models) {
      const id = modelKey(m);
      if (!id || (m.type && m.type !== "chat") || m.enabled === false || m.status === "deprecated") continue;
      const free = (m.cost ?? []).every((c: any) => !c.input && !c.output) && /free$/i.test(m.id);
      all.set(id, {
        id, name: (m.name ?? m.id) + " · " + (names.get(m.providerID) ?? m.providerID), efforts: (m.variants ?? []).map((v: any) => String(v.id)),
        context: m.limit?.context ?? null, output: m.limit?.output ?? null, pictures: (m.capabilities?.input ?? []).includes("image"), responses: false, free,
      });
    }
    const first = [...new Set(used)].filter((id) => all.has(id)).slice(0, LAST);
    const rest = rankOpencodeIds([...all.keys()].filter((id) => !first.includes(id)), 120);
    return [...first, ...rest].map((id) => all.get(id)!);
  }
}