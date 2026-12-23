// Date and time labels for the board's cards.
// Adapted from Stolos web/src/lib/format.ts (MIT, cayleb-james2008/stolos).
export function timeAgo(ts, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - ts) / 1000));
  if (s < 60) return "now";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  return h < 24 ? h + "h" : Math.floor(h / 24) + "d";
}

export function formatClock(ts) {
  const date = new Date(ts);
  return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
}

// The day shown on cards.
export function formatDate(ts) {
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// A compact day for rows.
export function formatShortDate(ts) {
  return new Date(ts).toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "2-digit" });
}

export function formatDateTime(ts) {
  return formatDate(ts) + " " + formatClock(ts);
}
