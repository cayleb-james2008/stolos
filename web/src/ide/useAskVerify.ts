import { useEffect, type MutableRefObject } from "react";
import { toast } from "sonner";

/** Put a follow-up verify prompt in the composer draft when a proof sheet requests it. */
export function useAskVerify(setDraft: (text: string) => void, draftRef: MutableRefObject<string>): void {
  useEffect(() => {
    const onAskVerify = (e: Event) => {
      const text = (e as CustomEvent).detail;
      if (typeof text !== "string" || !text) return;
      draftRef.current = text;
      setDraft(text);
      toast("Verify prompt ready in the composer — press Enter to send.");
    };
    window.addEventListener("fleet:ask-verify", onAskVerify);
    return () => window.removeEventListener("fleet:ask-verify", onAskVerify);
  }, [setDraft, draftRef]);
}
