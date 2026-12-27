import type { Folders } from "./folders.ts";
import type { Store } from "../store.ts";
import type { Snapshots } from "../snapshots.ts";
import type { Connections } from "../connections.ts";
import type { Events } from "./events.ts";
import type { Listener } from "./listener.ts";
import type { Learned } from "../practice/learned.ts";
import type { ToolServers } from "../tool-servers/servers.ts";
import type { RunHooks } from "./hooks.ts";

/** What every run uses; made once by Runs. */
export type Shared = {
  store: Store;
  events: Events;
  snapshots: Snapshots;
  listener: Listener;
  connections: Connections | null;
  fxPath: string;
  /** fx's own folder with its session logs. */
  fxHome: string;
  chatgptAuth: string;
  folders: Folders;
  learned: Learned;
  /** His tool servers, one list for all runs. */
  servers: ToolServers;
  /** Folder of helper profiles, mounted read-only into the box. */
  profiles: string;
  idleMs: number;
  cancelGraceMs: number;
  steerTimeoutMs: number;
  lookMs: number;
  checkTimeoutMs: number;
  watching: () => boolean;
  hooks: RunHooks;
  hindsightUrl?: string;
};
