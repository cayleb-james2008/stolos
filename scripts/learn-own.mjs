// Run one family's early jobs in the real app with no frozen lessons, then let the app's own idle
// practice find a correction or repair, prove it with its judge, and keep what it earned.
import fs from "node:fs";
import path from "node:path";
import { api, freePort, seedBase, sleep, startApp } from "./learn-app.mjs";
import { findAll } from "../server/src/practice/find.ts";

const PRACTICE_MS = 500;
const STALL_MS = 30_000;

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
};

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify(value, null, 2));
  fs.renameSync(file + ".tmp", file);
}

async function sessionPage(port, sessionId) {
  return api(port, "/api/sessions/" + sessionId, undefined, 15_000);
}

async function sendTurn({ port, app, sessionId, text, timeoutMs, model, connection, label }) {
  const before = await sessionPage(port, sessionId);
  const endedBefore = before.events.filter((e) => e.type === "turn.ended").length;
  const started = Date.now();
  await api(port, "/api/sessions/" + sessionId + "/prompt", { text }, 120_000);
  let page;
  for (;;) {
    if (Date.now() - started > timeoutMs) {
      await api(port, "/api/sessions/" + sessionId + "/cancel", {}, 10_000).catch(() => {});
      return { stop: label + " timed out after " + Math.round(timeoutMs / 1000) + "s" };
    }
    if (app.exitCode !== null) return { stop: "app exited during " + label };
    page = await sessionPage(port, sessionId);
    if (page.events.filter((e) => e.type === "turn.ended").length > endedBefore) break;
    await sleep(250);
  }
  const result = page.events.findLast((e) => e.type === "result")?.data ?? {};
  const end = page.events.filter((e) => e.type === "turn.ended").at(-1)?.data ?? {};
  const used = page.session ?? {};
  const line = String(result.line ?? result.reason ?? "");
  if (result.limit || end.stopReason === "refusal" || /free usage limit|limit is used up/i.test(line)) return { stop: "the free model limit ran out" };
  if (result.word === "STOPPED" || /deprecated/i.test(line)) return { stop: "the free model stopped: " + (line || result.word) };
  if (used.model !== model || used.connection !== connection) {
    return { stop: "the model changed to " + used.connection + "/" + used.model };
  }
  if (end.stopReason !== "end_turn") return { stop: label + " ended as " + String(end.stopReason) };
  return {
    info: {
      word: String(result.word ?? ""),
      line: String(result.line ?? result.reason ?? ""),
      seconds: +((Date.now() - started) / 1000).toFixed(1),
    },
    events: page.events,
    session: page.session,
  };
}

/**
 * Learn one family from its early jobs with the real app and its real practice path.
 * Returns kept rules (as the app wrote them), form files, and what happened; or `{ stopped }`.
 */
export async function learnFamily({ root, family, connection, model, keyStore, workRoot, timeoutMs, log = () => {} }) {
  const dir = path.join(workRoot, family.id);
  const data = path.join(dir, "data");
  const vault = path.join(dir, "vault");
  const progressFile = path.join(dir, "household.json");
  let progress = readJson(progressFile, { early: [] });
  const fresh = !fs.existsSync(path.join(dir, "project")) || !fs.existsSync(data);
  if (fresh) {
    fs.rmSync(dir, { recursive: true, force: true });
    seedBase(dir, root, family, connection, model);
    progress = { early: [] };
    writeJson(progressFile, progress);
  }
  const early = family.early;
  const scrub = (text) => String(text).replaceAll(dir, "/tmp/learning").replaceAll(root, ".");
  let earlyStop = null;

  if (early.some((_, i) => !progress.early[i]?.complete)) {
    const port = await freePort();
    const app = await startApp({ root, keyStore, data, vault, port, practiceMs: 86400000 });
    try {
      for (let i = 0; i < early.length && !earlyStop; i++) {
        if (progress.early[i]?.complete) continue;
        const item = early[i];
        let rec = progress.early[i];
        if (!rec) {
          const { session } = await api(port, "/api/sessions", { projectId: "p_" + family.id });
          rec = { id: item.id, sessionId: session.id, turnsDone: 0 };
          progress.early[i] = rec;
          writeJson(progressFile, progress);
        }
        const turns = [
          [1, "prompt", item.prompt, "first request"],
          [2, "correction", item.correction, "correction"],
        ];
        let lastPage = null;
        for (const [n, field, text, label] of turns) {
          if (rec.turnsDone >= n) continue;
          log("  learning " + family.id + ": " + item.id + " " + label);
          const sent = await sendTurn({ port, app, sessionId: rec.sessionId, text, timeoutMs, model, connection, label });
          if (sent.stop) {
            earlyStop = sent.stop;
            break;
          }
          rec.turnsDone = n;
          rec[field + "Result"] = sent.info;
          lastPage = sent;
          writeJson(progressFile, progress);
        }
        if (earlyStop) break;
        let page = lastPage ?? (await sessionPage(port, rec.sessionId));
        let events = page.events ?? [];
        let candidates = findAll(events);
        if (!candidates.length && rec.correctionResult?.word === "ANSWERED") {
          log("  learning " + family.id + ": " + item.id + " correction follow-up");
          const sent = await sendTurn({ port, app, sessionId: rec.sessionId, text: "Please make the code change for that correction now.", timeoutMs, model, connection, label: "correction follow-up" });
          if (sent.stop) {
            earlyStop = sent.stop;
            break;
          }
          rec.followUpResult = sent.info;
          rec.turnsDone = 3;
          page = sent;
          events = sent.events ?? [];
          candidates = findAll(events);
          writeJson(progressFile, progress);
        }
        rec.turns = page.session?.turns ?? events.filter((e) => e.type === "user.message").length;
        rec.candidates = candidates.length;
        rec.kinds = [...new Set(candidates.map((c) => c.kind))];
        rec.complete = true;
        writeJson(progressFile, progress);
      }
    } catch (err) {
      earlyStop = String(err?.message ?? err);
    } finally {
      await app.stop();
    }
    if (earlyStop) {
      fs.rmSync(dir, { recursive: true, force: true });
      return { stopped: true, reason: scrub(earlyStop) };
    }
  }

  const learnedFile = path.join(data, "learned.json");
  const toJudge = progress.early.filter((r) => r.complete && r.candidates > 0);
  const judgedAll = (raw = readJson(learnedFile, {})) =>
    toJudge.every((r) => Number(raw.judged?.[r.sessionId] ?? -1) >= Number(r.turns ?? 2));
  const lastPending = {};
  const pendingSteps = {};

  if (toJudge.length && !judgedAll()) {
    const port = await freePort();
    const app = await startApp({ root, keyStore, data, vault, port, practiceMs: PRACTICE_MS });
    let practiceStop = null;
    try {
      const deadline = Date.now() + timeoutMs;
      let lastChange = Date.now();
      let lastMtime = 0;
      let active = false;
      for (;;) {
        if (app.exitCode !== null) {
          practiceStop = "app exited during learning";
          break;
        }
        const rawNow = readJson(learnedFile, {});
        for (const [sid, p] of Object.entries(rawNow.pending ?? {})) {
          const step = { rule: p.lesson?.rule, must: p.lesson?.must, near: p.near, proof: p.proof, with: p.with, without: p.without, similar: p.similar, spent: p.spent };
          const shown = JSON.stringify(step);
          if (lastPending[sid] !== shown) {
            lastPending[sid] = shown;
            pendingSteps[sid] = step;
            log("  learning " + family.id + ": practice step " + shown.slice(0, 500));
          }
        }
        if (judgedAll(rawNow)) {
          const state = await api(port, "/api/learned", undefined, 5000).catch(() => ({}));
          if (!state.practising) break;
        }
        const stat = fs.statSync(learnedFile, { throwIfNoEntry: false });
        const mtime = stat?.mtimeMs ?? 0;
        if (mtime !== lastMtime) {
          lastMtime = mtime;
          lastChange = Date.now();
        }
        const state = await api(port, "/api/learned", undefined, 5000).catch(() => ({}));
        if (state.practising) {
          if (!active) log("  learning " + family.id + ": practice " + state.practising.title);
          active = true;
        }
        if (!judgedAll(rawNow) && !state.practising && active && Date.now() - lastChange > STALL_MS) {
          const line = app.stderr.split("\n").find((l) => l.includes("[fleet-ide] practice:"));
          practiceStop = line ? "practice stopped: " + line.replace(/^.*practice: /, "") : "the free model limit ran out";
          break;
        }
        if (Date.now() > deadline) {
          practiceStop = "learning timed out after " + Math.round(timeoutMs / 1000) + "s";
          break;
        }
        await sleep(500);
      }
      const errors = app.stderr.split("\n").filter((l) => l.includes("[fleet-ide] practice:"));
      if (errors.length) log("  learning " + family.id + ": practice errors: " + scrub(errors.join(" | ")));
    } catch (err) {
      practiceStop = String(err?.message ?? err);
    } finally {
      await app.stop();
    }
    if (practiceStop) {
      return { stopped: true, reason: scrub(practiceStop) };
    }
  }

  const raw = readJson(learnedFile, {});
  const rules = Array.isArray(raw.rules) ? raw.rules : [];
  const retired = Array.isArray(raw.retired) ? raw.retired : [];
  const forms = {};
  for (const rule of rules) {
    if (!rule.form || rule.form === "lesson" || !rule.formPath) continue;
    const file = path.join(dir, "project", rule.formPath);
    if (fs.existsSync(file)) forms[rule.formPath] = fs.readFileSync(file, "utf8");
  }
  const household = progress.early.map((rec) => {
    const item = early.find((e) => e.id === rec.id);
    return {
      id: rec.id,
      prompt: item?.prompt,
      correction: item?.correction,
      turnsDone: rec.turnsDone,
      candidates: rec.candidates,
      kinds: rec.kinds,
      promptResult: rec.promptResult,
      correctionResult: rec.correctionResult,
      followUpResult: rec.followUpResult,
    };
  });
  fs.rmSync(dir, { recursive: true, force: true });
  try {
    if (!fs.readdirSync(workRoot).length) fs.rmdirSync(workRoot);
  } catch {}
  return { rules, retired, last: raw.last ?? null, forms, household, practice: pendingSteps };
}
