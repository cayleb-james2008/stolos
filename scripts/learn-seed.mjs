// Model selection and run-directory seeding helpers for scripts/learn-measure.mjs.
import fs from "node:fs";
import path from "node:path";
import { bundled, isFreeModel } from "../server/src/model-catalog.ts";
import { Learned } from "../server/src/practice/learned.ts";
import { START_WEIGHT } from "../server/src/practice/odds.ts";
import { api, freePort, seedBase, startApp } from "./learn-app.mjs";

export const isFreeOf = (conn, id) => {
  const info = bundled(conn).find((m) => m.id === id);
  return isFreeModel(conn, info ?? { id, free: /(-|:)free$/.test(id) });
};

function parseModelArg(raw) {
  const slash = raw.indexOf("/");
  if (slash > 0) return { connection: raw.slice(0, slash), model: raw.slice(slash + 1) };
  return { connection: "opencode-go", model: raw };
}

/** Choose the connection and free model: explicit --model, or any ready free model from /api/connections, else bundled default. */
export async function resolveFreeModel({ modelArg, spec, root, keyStore, tempRoot }) {
  if (modelArg) {
    const picked = parseModelArg(String(modelArg));
    if (!isFreeOf(picked.connection, picked.model)) {
      throw new Error("Only a free model may be used. " + picked.connection + "/" + picked.model + " is not marked free.");
    }
    return picked;
  }
  const probeRoot = path.join(tempRoot, "probe");
  const data = path.join(probeRoot, "data");
  const vault = path.join(probeRoot, "vault");
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(vault, { recursive: true });
  let app = null;
  try {
    const port = await freePort();
    app = await startApp({ root, keyStore, data, vault, port, practiceMs: 86400000 });
    const res = await api(port, "/api/connections", undefined, 15_000);
    const list = Array.isArray(res) ? res : Array.isArray(res?.connections) ? res.connections : [];
    for (const info of list) {
      if (info?.state !== "ready") continue;
      const found = (info.models ?? []).find((m) => isFreeModel(info.id, m));
      if (found) return { connection: info.id, model: found.id };
    }
  } catch {
    // Fall back to the spec or bundled free model when /api/connections cannot be probed.
  } finally {
    if (app) await app.stop();
    fs.rmSync(probeRoot, { recursive: true, force: true });
  }
  const connection = "opencode-go";
  const model = spec.model || bundled(connection).find((m) => m.free)?.id;
  if (!model || !isFreeOf(connection, model)) {
    throw new Error("Only a free model may be used. " + String(model) + " is not marked free.");
  }
  return { connection, model };
}

export function seedRunDir({ root, runRoot, family, arm, ownLessons, lessonsMode, connection, model }) {
  const { projectDir, data, vault } = seedBase(runRoot, root, family, connection, model);
  if (arm === "on") {
    const learned = new Learned(data);
    if (lessonsMode === "frozen") {
      const seen = new Set();
      for (const early of family.early) {
        if (seen.has(early.rule)) continue;
        seen.add(early.rule);
        const now = Date.now();
        learned.add({
          id: "rule_" + family.id + "_" + (seen.size - 1),
          text: early.rule,
          projectId: "p_" + family.id,
          from: { projectId: "p_" + family.id, sessionId: "early_" + early.id, title: early.id, asked: early.prompt, said: early.correction },
          right: { with: [2, 2], without: [0, 2] },
          at: now,
          model,
          weight: START_WEIGHT,
          usedAt: now,
        });
      }
    } else {
      for (const rule of ownLessons?.rules ?? []) learned.add(structuredClone(rule));
      for (const [rel, content] of Object.entries(ownLessons?.forms ?? {})) {
        if (!rel || path.isAbsolute(rel) || rel.includes("..")) continue;
        const dest = path.resolve(projectDir, rel);
        if (!dest.startsWith(projectDir + path.sep)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, String(content));
        if (rel.endsWith(".sh")) fs.chmodSync(dest, 0o755);
      }
    }
  }
  return { projectDir, data, vault };
}
