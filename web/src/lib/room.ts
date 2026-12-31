// How the window's width is shared between the chat and the columns beside it when he drags an edge. The chat gives
// first, down to 420 px; then the columns give way, the one he dragged last only when nothing else can (columns.css).
const COLUMNS = { left: ".column-left", drawer: ".column-drawer", panel: ".beside" };
const LEAST = 420;
const AT_REST = 640;
const CHAT = "stolos.size.chat";
const LAST = "stolos.size.last";

const shares = (name: string): boolean => name in COLUMNS;

/** `px` null is the usual least, which the style sheet knows. */
function chatLeast(px: number | null) {
  if (px === null) document.documentElement.style.removeProperty("--chat-least");
  else document.documentElement.style.setProperty("--chat-least", px + "px");
}

/** A column has arrived: what he left the chat and whose edge he last held still count. */
export function restoreRoom(name: string, column: HTMLElement) {
  if (!shares(name)) return;
  const px = Number(localStorage.getItem(CHAT));
  chatLeast(px >= LEAST && px < AT_REST ? px : null);
  if (localStorage.getItem(LAST) === name) column.dataset.mine = "";
}

/** He takes hold of an edge. Every column first keeps the width he sees, so that nothing jumps under the pointer. */
export function takeRoom(name: string, column: HTMLElement) {
  if (!shares(name)) return;
  const seen = Object.entries(COLUMNS).flatMap(([other, selector]) => {
    const el = document.querySelector<HTMLElement>(selector);
    return el ? [{ el, other, width: el.getBoundingClientRect().width }] : [];
  });
  for (const { el, other, width } of seen) {
    el.style.setProperty("--size-" + other, width + "px");
    delete el.dataset.mine;
  }
  column.dataset.mine = "";
  localStorage.setItem(LAST, name);
  chatLeast(LEAST);
}

/** He let go: the chat keeps what he left it, so a reload or a smaller window does not take it back. */
export function settleRoom(name: string) {
  const chat = document.querySelector("main");
  if (!shares(name) || !chat) return;
  const width = Math.floor(chat.getBoundingClientRect().width);
  if (width < AT_REST) {
    const px = Math.max(LEAST, width);
    localStorage.setItem(CHAT, String(px));
    chatLeast(px);
  } else {
    localStorage.removeItem(CHAT);
    chatLeast(null);
  }
}