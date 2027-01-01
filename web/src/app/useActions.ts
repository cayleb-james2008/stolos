// Everything he can ask the server to do. A failure is said once, in plain words.
import { useMemo, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { api, errText, NoAnswer, sessionUrl } from "@/lib/api";
import { NO_DRAFT, draftOf, setDraft } from "@/lib/drafts";
import { toMessageBox } from "@/lib/hooks";
import { freeing } from "@/lib/freeing";
import type { AskState } from "@/lib/run-state";
import { meant, spoken } from "../../../opencode/gui/spoken.ts";
import { saysYes } from "../../../opencode/gui/words.ts";
import type { AppState, ConfigOption, ConnectionId, ProjectRec, PromptImage, SessionRec } from "@/lib/types";

type Deps = {
  openId: string | null;
  running: MutableRefObject<boolean>;
  /** The questions that wait for words of his, and what waits for his yes, the oldest first. */
  asked: MutableRefObject<{ questions: AskState[]; approvals: AskState[] }>;
  open: (id: string | null) => Promise<void>;
  putSession: (s: SessionRec) => void;
  setState: Dispatch<SetStateAction<AppState | null>>;
  refresh: () => Promise<void>;
  setConfig: (c: ConfigOption[]) => void;
  /** Shows his message at once. What it returns is told how the sending went, null when no answer came, and says whether
   *  the server has it. */
  say: (id: string, text: string, images: PromptImage[], steer?: boolean) => (sent: boolean | null) => Promise<boolean>;
  stopping: (id: string, on: boolean) => void;
  onError: (text: string) => void;
};

/** A card that came up this moment is not what he is answering. */
const SEEN_MS = 1_500;
const YES = new Set(["yes", "once", "run", "all", "always"]);

export function useActions({ openId, running, asked, open, putSession, setState, refresh, setConfig, say, stopping, onError }: Deps) {
  return useMemo(() => {
    /** Run a request; true when it worked. */
    const attempt = async (what: string, work: () => Promise<unknown>): Promise<boolean> => {
      try {
        await work();
        return true;
      } catch (e) {
        onError(what + ": " + errText(e));
        return false;
      }
    };
    const post = (what: string, tail: string, body: unknown = {}, id = openId) =>
      id ? attempt(what, () => api(sessionUrl(id, tail), body)) : Promise.resolve(false);

    const newRun = async (projectId: string | null): Promise<boolean> =>
      attempt("Could not start a run", async () => {
        const r = await api<{ session: SessionRec }>("/api/sessions", projectId ? { projectId } : {});
        putSession(r.session);
        await open(r.session.id);
      });

    const sumUp = (id: string) =>
      freeing(id, async () => {
        let failed: string | undefined;
        const heard = await attempt("Could not sum up the chat", async () => {
          ({ failed } = await api<{ failed?: string }>(sessionUrl(id, "compact"), {}));
          // The chat on the screen has a line about it already.
          if (failed && id !== openId) throw new Error(failed);
        });
        return heard && !failed;
      });

    const answer = (id: string, choice: string, text?: string) => post("Could not answer", "answer", { id, choice, ...(text ? { text } : {}) });
    /** What he has answered, before the server says so. */
    const answering = new Set<string>();
    /** `steer`: added to the work that is running. */
    const deliver = async (id: string, clean: string, images: PromptImage[], steer = false): Promise<boolean> => {
      const settle = say(id, clean, images, steer);
      try {
        await api(sessionUrl(id, steer ? "steer" : "prompt"), { text: clean, ...(images.length ? { images } : {}) });
        return await settle(true);
      } catch (e) {
        if (await settle(e instanceof NoAnswer ? null : false)) return true;
        onError("Could not send: " + errText(e));
        return false;
      }
    };

    /** His own words at a card, as the button they mean. "unsure": they could be a yes and could be a no, so nothing was
     *  answered. With a yes, all he said goes out as his next words when it says more than that. At a question his yes
     *  counts at once, whatever he adds: there is no step to hold back. */
    const reply = async (ask: AskState, words: string): Promise<boolean | "unsure"> => {
      let how = meant(ask.options, words);
      if (how === "unsure") return how;
      if (how === "other") return answer(ask.id, "reply", words);
      if (ask.kind === "question" && how.choice === "reply" && saysYes(words)) how = { choice: "yes", more: words };
      const heard = await answer(ask.id, how.choice, how.text);
      if (heard && how.more && openId) void deliver(openId, how.more, [], true);
      return heard;
    };
    /** A button he pressed, with the words that stand beside it: the reason for a no, and with a yes what he wants besides. */
    const press = async (ask: AskState, choice: string, words: string): Promise<boolean> => {
      const clean = words.trim(), { says, more } = spoken(clean);
      if (!clean || ask.kind === "question") return answer(ask.id, choice);
      if (!YES.has(choice)) return answer(ask.id, choice, says === "no" && !more ? undefined : clean);
      const heard = await answer(ask.id, choice);
      const besides = more ?? (["yes", "always", "no"].includes(says) ? "" : clean);
      if (heard && besides && openId) void deliver(openId, besides, [], true);
      return heard;
    };
    /** What he sends while something waits for him, if it is the answer to that; null when it is a message. */
    const heardAs = (clean: string): { id: string; work: () => Promise<boolean | "unsure"> } | null => {
      const free = (a: AskState) => !answering.has(a.id);
      const question = asked.current.questions.find(free);
      if (question) {
        const plain = question.options.length === 2 && question.options.every((o) => o.id === "yes" || o.id === "no");
        return { id: question.id, work: () => (plain && typeof meant(question.options, clean) === "object" ? reply(question, clean) : answer(question.id, "reply", clean)) };
      }
      const card = asked.current.approvals.find(free), { late, asks } = spoken(clean);
      // A question about the step goes to the agent, which answers and then asks for it again. Other words are to be added.
      if (!card || Date.now() - (card.at ?? 0) < SEEN_MS || late || (typeof meant(card.options, clean) === "string" && !asks)) return null;
      return { id: card.id, work: () => reply(card, clean) };
    };

    return {
      newRun,
      reply,
      press,
      async send(text: string, images: PromptImage[]): Promise<boolean> {
        const clean = text.trim();
        // However that goes, the order itself is not put back into the box.
        if (clean === "/compact") return openId ? sumUp(openId).then(() => true) : false;
        const rename = /^\/rename\s+(.+)$/.exec(clean);
        if (rename) return post("Could not rename", "rename", { title: rename[1] });
        if (!openId) return false;
        // What he says while a question waits is the answer to it, and so is a yes or a no at what waits for one. Words with
        // a picture go as a message.
        const answers = images.length ? null : heardAs(clean);
        if (answers) {
          answering.add(answers.id);
          const heard = (await answers.work()) === true;
          if (!heard) answering.delete(answers.id);
          return heard;
        }
        return deliver(openId, clean, images, running.current);
      },
      /** Sends his first words to a run the start screen has just picked. */
      sendTo: (id: string, text: string, images: PromptImage[]): Promise<boolean> =>
        running.current ? Promise.resolve(false) : deliver(id, text.trim(), images),
      /** The engine needs most of a second to start, so it starts while he types. */
      warm: () => void (openId && !running.current && api(sessionUrl(openId, "warm"), {}).catch(() => {})),
      // A step that is under way may take seconds to end, so the screen says at once that he was heard.
      async stop(): Promise<void> {
        if (!openId) return;
        stopping(openId, true);
        if (!(await post("Could not stop", "cancel"))) stopping(openId, false);
      },
      /** One helper only. The others and the main agent go on. */
      stopHelper: (helper: string) => post("Could not stop it", "stop-helper", { id: helper }),
      /** All of them, when the main agent has handed the work out and waits. */
      stopHelpers: () => post("Could not stop them", "stop-helpers"),
      // Words of his own are the choice "reply".
      answer,
      undo: (turnId: string) => post("Could not undo", "undo", { turnId }),
      check: () => post("Could not run the check", "check"),
      /** A server the agent started answers only inside its box until its port is opened. */
      openLocal: (address: string) =>
        openId
          ? attempt("Could not open it", async () => {
              const url = new URL(address);
              const { port } = await api<{ port: number | null }>(sessionUrl(openId, "open-port"), { port: Number(url.port || (url.protocol === "https:" ? 443 : 80)) });
              if (!port) throw new Error("nothing answers at " + url.host + " now. Ask for the server to be started again.");
              url.port = String(port);
              if (url.hostname === "0.0.0.0") url.hostname = "localhost";
              window.open(url, "_blank", "noopener,noreferrer");
            })
          : Promise.resolve(false),
      pickModel: (connection: ConnectionId, model: string, effort?: string) =>
        post("Could not change the model", "model", { connection, model, ...(effort ? { effort } : {}) }).then(async (ok) => {
          if (ok) await refresh();
          return ok;
        }),
      pickOption: (configId: string, value: string) =>
        openId
          ? attempt("Could not change that", async () => {
              const r = await api<{ configOptions: ConfigOption[] }>(sessionUrl(openId, "config"), { configId, value });
              if (r?.configOptions) setConfig(r.configOptions);
              await refresh();
            })
          : Promise.resolve(false),
      rename: (id: string, title: string) => post("Could not rename", "rename", { title }, id).then(() => refresh()),
      compact: sumUp,
      /** A message that still waits comes back into the box, before what stands there. */
      async takeBack(id: string, add: string, text: string, images: PromptImage[] = []): Promise<void> {
        if (!(await post("Could not take it back", "takeback", { id: add }, id))) return;
        setDraft(id, (now) => ({ text: [text, now.text].filter(Boolean).join("\n"), images: [...images, ...now.images] }));
        requestAnimationFrame(toMessageBox);
      },
      remove: (id: string) =>
        attempt("Could not delete the run", async () => {
          // His own order: what he had not sent in it goes too.
          const unsent = draftOf(id);
          setDraft(id, NO_DRAFT);
          await api(sessionUrl(id, "remove"), {}).catch((e) => {
            setDraft(id, unsent);
            throw e;
          });
          if (id === openId) await open(null);
          await refresh();
        }),
      addProject: async (path: string) => {
        const r = await api<{ project: ProjectRec; state: AppState }>("/api/projects", { path });
        setState((before) => ({ ...r.state, learned: before?.learned }));
        const latest = r.state.sessions.filter((s) => s.projectId === r.project.id).sort((a, b) => b.updatedAt - a.updatedAt)[0];
        if (latest) await open(latest.id);
        else await newRun(r.project.id);
      },
      removeProject: (projectId: string) =>
        attempt("Could not remove the project", async () => {
          await api("/api/projects/" + encodeURIComponent(projectId) + "/remove", {});
          await refresh();
        }),
    };
  }, [openId, running, open, putSession, setState, refresh, setConfig, say, stopping, onError]);
}

export type Actions = ReturnType<typeof useActions>;
