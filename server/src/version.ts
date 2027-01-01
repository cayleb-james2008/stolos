// The version stands in one place: package.json.
import { readFileSync } from "node:fs";

export const APP_VERSION: string = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
