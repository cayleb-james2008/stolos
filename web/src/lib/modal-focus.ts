// Shared modal focus containment for portalled dialogs and phone drawers.
// Keeps Tab/Shift+Tab inside the top layer, makes the app root inert/non-interactive,
// moves focus in on open and restores it to the opener on close.

const TABBABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "object",
  "embed",
  "[tabindex]:not([tabindex='-1'])",
  "[contenteditable='true']",
].join(",");

type Layer = {
  dialog: HTMLElement;
  opener: HTMLElement | null;
  onKeyDown: (event: KeyboardEvent) => void;
  onFocusIn: (event: FocusEvent) => void;
};

const layers: Layer[] = [];
let savedRoot: { inert: boolean; ariaHidden: string | null } | null = null;

function isVisible(el: HTMLElement): boolean {
  if (el.closest("[hidden], [inert], [aria-hidden='true']")) return false;
  if (el.getClientRects().length === 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

function tabbableIn(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(TABBABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute("disabled") && el.tabIndex >= 0 && isVisible(el),
  );
}

function focusElement(el: HTMLElement) {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

function activateRootInert() {
  const root = document.getElementById("root");
  if (!root || savedRoot) return;
  savedRoot = {
    inert: root.hasAttribute("inert"),
    ariaHidden: root.getAttribute("aria-hidden"),
  };
  root.setAttribute("inert", "");
  root.setAttribute("aria-hidden", "true");
}

function restoreRootInert() {
  const root = document.getElementById("root");
  if (!root || !savedRoot) return;
  if (!savedRoot.inert) root.removeAttribute("inert");
  if (savedRoot.ariaHidden === null) root.removeAttribute("aria-hidden");
  else root.setAttribute("aria-hidden", savedRoot.ariaHidden);
  savedRoot = null;
}

function topLayer(): Layer | undefined {
  return layers[layers.length - 1];
}

/**
 * Trap focus inside a modal element. Call when the modal mounts or opens; call the
 * returned cleanup when it closes or unmounts. `opener` should be captured before
 * the modal moves focus (defaults to the current active element when outside).
 */
export function activateModalFocus(
  dialog: HTMLElement,
  options: { opener?: HTMLElement | null; initialFocus?: HTMLElement | null } = {},
): () => void {
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const opener =
    options.opener && options.opener.isConnected && !dialog.contains(options.opener)
      ? options.opener
      : active && !dialog.contains(active)
        ? active
        : null;

  const focusFirst = () => {
    if (dialog.contains(document.activeElement)) return;
    const target = options.initialFocus ?? tabbableIn(dialog)[0] ?? dialog;
    focusElement(target);
  };

  const layer: Layer = {
    dialog,
    opener,
    onKeyDown(event) {
      if (topLayer() !== layer || event.key !== "Tab") return;
      const items = tabbableIn(dialog);
      if (items.length === 0) {
        event.preventDefault();
        focusElement(dialog);
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!current || !dialog.contains(current)) {
        event.preventDefault();
        focusElement(event.shiftKey ? last : first);
        return;
      }
      if (event.shiftKey && current === first) {
        event.preventDefault();
        focusElement(last);
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        focusElement(first);
      }
    },
    onFocusIn(event) {
      if (topLayer() !== layer) return;
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (dialog.contains(target)) return;
      // A nested layer is handled by its own top-layer listener; anything else is
      // stray focus (for example a browser or library focus guard) and comes back in.
      focusFirst();
    },
  };

  layers.push(layer);
  activateRootInert();
  document.addEventListener("keydown", layer.onKeyDown, true);
  document.addEventListener("focusin", layer.onFocusIn, true);

  // Focus on the next frame too, so library open-focus effects cannot leave focus outside.
  focusFirst();
  const frame = window.requestAnimationFrame(() => {
    if (topLayer() === layer) focusFirst();
  });

  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    window.cancelAnimationFrame(frame);
    document.removeEventListener("keydown", layer.onKeyDown, true);
    document.removeEventListener("focusin", layer.onFocusIn, true);
    const index = layers.indexOf(layer);
    if (index !== -1) layers.splice(index, 1);
    if (layers.length === 0) restoreRootInert();
    const remaining = topLayer();
    if (remaining) {
      const target = tabbableIn(remaining.dialog)[0] ?? remaining.dialog;
      focusElement(target);
    } else if (opener && opener.isConnected) {
      focusElement(opener);
    }
  };
}
