// The keys, in one place: what OpenCode's desktop app answers to for the same things, besides Stolos's own.
// New run is the exception: OpenCode's Ctrl+N and Ctrl+T belong to the browser window.
export const KEY = {
  newRun: "Ctrl+Shift+S",
  palette: "Ctrl+K",
  search: "Ctrl+Shift+F",
  models: "Ctrl+'",
  effort: "Ctrl+Shift+D",
  mode: "Ctrl+.",
  runList: "Ctrl+Shift+B",
  previous: "Alt+↑",
  next: "Alt+↓",
  stop: "Ctrl+G",
  files: "Ctrl+B",
  terminal: "Ctrl+`",
  changes: "Ctrl+Shift+G",
} as const;

/** What the composer's pickers are asked to do; they know which levels and modes there are. */
export const CYCLE = "stolos:cycle";
export const cycle = (what: "effort" | "mode") => window.dispatchEvent(new CustomEvent(CYCLE, { detail: what }));
