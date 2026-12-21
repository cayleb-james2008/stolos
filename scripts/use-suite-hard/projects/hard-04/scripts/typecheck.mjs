import { spawnSync } from "node:child_process";
const tsc = process.env.STOLOS_TSC || "tsc";
const r = spawnSync(tsc, ["--noEmit", "-p", "tsconfig.json"], { stdio: "inherit" });
process.exit(r.status ?? 1);
