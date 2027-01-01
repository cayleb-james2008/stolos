// Small moves on the screen that no part of it does for itself: the cursor into the message box, a question into view.
const messageBox = () => document.querySelector<HTMLTextAreaElement>("textarea[aria-label=Message]");

/** The cursor behind the words that were just put there. */
export function toWords(length: number): void {
  const put = () => {
    const box = messageBox();
    box?.focus();
    box?.setSelectionRange(length, length);
  };
  // At once: words he says straight after go in behind these. A sheet that closes may still take the cursor back.
  put();
  requestAnimationFrame(() => document.activeElement !== messageBox() && put());
}

/** The full question, in the chat. */
export function toAsk(id: string): void {
  requestAnimationFrame(() => {
    const card = document.querySelector('[data-ask="' + CSS.escape(id) + '"]');
    card?.scrollIntoView({ block: "center" });
    card?.querySelector("button")?.focus({ preventScroll: true });
  });
}