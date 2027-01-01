// What a screen needs to know when it opens.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { boxStatus } from "../box.ts";
import { listSkills } from "../fleet.ts";
import { vaultSettings } from "../vault-path.ts";
import { APP_VERSION } from "../version.ts";
import type { Runs } from "./runs.ts";

export function coreState() {
  const file = process.env.STOLOS_CORE || path.resolve(import.meta.dirname, "../../../core/build/stolos-core");
  return { path: file, exists: fs.existsSync(file) };
}

/** `starts`: what a new chat in OpenCode begins with, when new runs go there. */
export function screenState({ store, fx, starts }: { store: Runs["store"]; fx: ReturnType<Runs["fx"]>; starts?: { model?: string; effort?: string } }) {
  const settings = store.state.settings;
  return {
    app: { name: "fleet-ide", version: APP_VERSION },
    projects: store.listProjects(),
    sessions: store.listSessions(),
    settings: {
      ...vaultSettings(settings?.vaultPath), model: starts?.model ? { connection: "opencode", ...starts } : settings?.model ?? null,
      practice: store.practiceOn(), notify: store.notifyOn(), intake: store.intakeOn(), codeMode: store.codeModeOn(),
    },
    skills: listSkills(),
    core: coreState(),
    box: boxStatus(),
    fx,
    home: os.homedir(),
    dataDir: store.dir,
    logs: store.logStatus(),
  };
}