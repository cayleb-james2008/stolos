import os from "node:os";
import { coreInfo } from "./gate.ts";
import { listSkills } from "./fleet.ts";
import { METHOD_STEPS } from "./method.ts";
import type { EngineStateCtx } from "./engine-types.ts";
import { APP_VERSION } from "./version.ts";

export function engineState(ctx: EngineStateCtx) {
  return {
    app: { name: "fleet-ide", version: APP_VERSION },
    projects: ctx.store.listProjects(),
    sessions: ctx.store.listSessions(),
    method: { steps: METHOD_STEPS },
    skills: listSkills(),
    core: coreInfo(),
    fx: { path: ctx.fxPath, version: ctx.fxVersion, ready: ctx.fxReady() },
    home: os.homedir(),
    dataDir: ctx.store.dir,
    logs: ctx.store.logStatus(),
  };
}
