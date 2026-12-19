import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { PromptImage } from "@/lib/types";
import { activePermission } from "@/lib/reduce";
import type { Transcript as TranscriptState } from "@/lib/reduce";
import { errText } from "@/ide/appHelpers";

export type RunActionsDeps = {
  activeSessionRef: MutableRefObject<string | null>;
  transcriptRef: MutableRefObject<TranscriptState>;
  draftsRef: MutableRefObject<Map<string, string>>;
  draft: string;
  draftImages: PromptImage[];
  setDraft: Dispatch<SetStateAction<string>>;
  setDraftImages: Dispatch<SetStateAction<PromptImage[]>>;
  setBusySend: Dispatch<SetStateAction<boolean>>;
  setBusyPerm: Dispatch<SetStateAction<boolean>>;
  setManageSessionId: Dispatch<SetStateAction<string | null>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setPaletteOpen: Dispatch<SetStateAction<boolean>>;
  setTranscript: Dispatch<SetStateAction<TranscriptState>>;
  handleRenameSession: (id: string, title: string) => Promise<void>;
};

export function useRunActions(deps: RunActionsDeps) {
  const {
    activeSessionRef,
    transcriptRef,
    draftsRef,
    draft,
    draftImages,
    setDraft,
    setDraftImages,
    setBusySend,
    setBusyPerm,
    setManageSessionId,
    setSettingsOpen,
    setPaletteOpen,
    setTranscript,
    handleRenameSession,
  } = deps;

  const handleCompact = useCallback(async (): Promise<boolean> => {
    const sid = activeSessionRef.current;
    if (!sid) return false;
    toast("Compacting the run context");
    try {
      await api("/api/sessions/" + encodeURIComponent(sid) + "/compact", { body: {} });
      toast("Context compacted for the next turn");
      return true;
    } catch (e) {
      toast("Compact failed: " + errText(e));
      return false;
    }
  }, []);

  const sendText = useCallback(
    async (text: string, images: PromptImage[] = []) => {
      const clean = text.trim();
      const sid = activeSessionRef.current;
      if ((!clean && !images.length) || !sid) return false;
      const runningNow = transcriptRef.current.running;
      if (runningNow && images.length) {
        toast("Images can only be sent with a new prompt, not a steer.");
        return false;
      }
      if (!runningNow && !images.length) {
        const cmd = /^\/([A-Za-z0-9_-]+)(?:\s+([\s\S]*))?$/.exec(clean);
        if (cmd) {
          const name = cmd[1].toLowerCase();
          const arg = (cmd[2] || "").trim();
          if (name === "compact" && !arg) {
            setBusySend(true);
            try {
              return await handleCompact();
            } finally {
              setBusySend(false);
            }
          }
          if (name === "rename") {
            if (!arg) {
              setManageSessionId(sid);
              return true;
            }
            try {
              await handleRenameSession(sid, arg);
              return true;
            } catch (e) {
              toast("Rename failed: " + errText(e));
              return false;
            }
          }
        }
      }
      setBusySend(true);
      try {
        if (runningNow) {
          await api("/api/sessions/" + encodeURIComponent(sid) + "/steer", { body: { text: clean } });
        } else {
          await api("/api/sessions/" + encodeURIComponent(sid) + "/prompt", {
            body: { text: clean, ...(images.length ? { images } : {}) },
          });
        }
        return true;
      } catch (e) {
        toast("Send failed: " + errText(e));
        return false;
      } finally {
        setBusySend(false);
      }
    },
    [handleCompact, handleRenameSession],
  );

  const handleSend = useCallback(async () => {
    const ok = await sendText(draft, draftImages);
    if (ok) {
      const sid = activeSessionRef.current;
      if (sid) draftsRef.current.delete(sid);
      setDraft("");
      setDraftImages([]);
    }
  }, [draft, draftImages, sendText]);

  const handleStop = useCallback(async () => {
    const sid = activeSessionRef.current;
    if (!sid) return;
    try {
      await api("/api/sessions/" + encodeURIComponent(sid) + "/cancel", { body: {} });
      toast("Stopping the running turn");
    } catch (e) {
      toast("Stop failed: " + errText(e));
    }
  }, []);

  const handlePermission = useCallback(async (optionId: string | null) => {
    const sid = activeSessionRef.current;
    const req = activePermission(transcriptRef.current);
    if (!sid || !req) return;
    setBusyPerm(true);
    try {
      await api("/api/sessions/" + encodeURIComponent(sid) + "/permission", { body: { requestId: req.requestId, optionId } });
    } catch (e) {
      toast("Approval failed: " + errText(e));
    } finally {
      setBusyPerm(false);
    }
  }, []);

  const handleSetConfig = useCallback(async (configId: string, value: string) => {
    const sid = activeSessionRef.current;
    if (!sid) {
      toast("Open a run before changing the model");
      return;
    }
    try {
      const res = await api<{ configOptions: TranscriptState["configOptions"] }>("/api/sessions/" + encodeURIComponent(sid) + "/config", {
        body: { configId, value },
      });
      if (res?.configOptions) setTranscript((t) => ({ ...t, configOptions: res.configOptions }));
    } catch (e) {
      toast("Setting failed: " + errText(e));
    }
  }, []);

  const handleComposerCommand = useCallback(
    (name: string) => {
      if (name === "compact") {
        setDraft("");
        void handleCompact();
        return;
      }
      if (name === "rename") {
        setDraft("/rename ");
        return;
      }
      setDraft("/" + name + " ");
    },
    [handleCompact],
  );

  const handleCloseRuntime = useCallback(async () => {
    const sid = activeSessionRef.current;
    if (!sid) return;
    try {
      await api("/api/sessions/" + encodeURIComponent(sid) + "/close", { body: {} });
      toast("Engine disconnected. The next prompt resumes the session.");
    } catch (e) {
      toast("Disconnect failed: " + errText(e));
    }
  }, []);

  const handleRetro = useCallback(async (note: string) => {
    const sid = activeSessionRef.current;
    try {
      const url = sid ? "/api/sessions/" + encodeURIComponent(sid) + "/retro" : "/api/lessons";
      const res = await api<{ ok: boolean; output: string }>(url, { body: { note } });
      if (res.ok) toast("Lesson recorded in the Fleet vault");
      return res;
    } catch (e) {
      return { ok: false, output: errText(e) };
    }
  }, []);

  const insertSkill = useCallback((name: string) => {
    setDraft((d) => (d.trim() ? "$" + name + " " + d : "$" + name + " "));
    setSettingsOpen(false);
    setPaletteOpen(false);
    toast("Skill $" + name + " placed at the start of the prompt");
  }, []);

  return {
    handleCompact,
    sendText,
    handleSend,
    handleStop,
    handlePermission,
    handleSetConfig,
    handleComposerCommand,
    handleCloseRuntime,
    handleRetro,
    insertSkill,
  };
}
