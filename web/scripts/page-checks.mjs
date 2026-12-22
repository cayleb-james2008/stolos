// What every screenshot must pass: nothing wider than the window, every control named, text readable.
export function inspect() {
  const out = [];
  const width = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > width) out.push("the page scrolls sideways");
  const scope = document.querySelector("dialog:modal") || document.body;
  const shown = (el) => el.checkVisibility({ visibilityProperty: true }) && el.getClientRects().length > 0;
  const scrolls = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX) && p.getBoundingClientRect().right <= width + 1) return true;
    return false;
  };
  for (const el of scope.querySelectorAll("*")) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.right > width + 1 && !scrolls(el)) out.push("sticks out: " + el.tagName + " " + String(el.className).slice(0, 60));
  }
  for (const el of scope.querySelectorAll("button, a[href], input:not([hidden]), textarea, select, summary, [role=tab], [role=meter], [role=img], img")) {
    if (!shown(el)) continue;
    const name = el.getAttribute("aria-label") || el.getAttribute("alt") || el.labels?.[0]?.textContent || el.textContent || el.getAttribute("placeholder") || el.querySelector("[aria-label]")?.getAttribute("aria-label");
    if (!name?.trim()) out.push("no name: " + el.outerHTML.slice(0, 90));
  }

  // Contrast of text on the first solid colours behind it.
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (css) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = css;
    canvas.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, under) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]));
  const luminance = (c) => c.reduce((sum, v, i) => {
    const s = v / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  }, 0);
  const behind = (el) => {
    const layers = [];
    for (let p = el; p; p = p.parentElement) {
      const c = rgba(getComputedStyle(p).backgroundColor);
      if (c[3]) layers.push(c);
      if (c[3] >= 0.99) break;
    }
    return layers.reverse().reduce((under, layer) => over(layer, under), rgba(getComputedStyle(document.body).backgroundColor).slice(0, 3));
  };
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement;
    if (!walker.currentNode.textContent.trim() || seen.has(el) || !shown(el) || el.closest(".sr-only, .shimmer, svg, :disabled, option")) continue;
    seen.add(el);
    const style = getComputedStyle(el);
    if (parseFloat(style.fontSize) < 12) out.push("text under 12px: " + el.textContent.slice(0, 40));
    const back = behind(el);
    const [a, b] = [luminance(over(rgba(style.color), back)), luminance(back)].sort((x, y) => y - x);
    const ratio = (a + 0.05) / (b + 0.05);
    if (ratio < 4.5) out.push("contrast " + ratio.toFixed(2) + ": " + el.textContent.trim().slice(0, 40));
  }
  return [...new Set(out)];
}
