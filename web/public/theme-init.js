(function () {
  var root = document.documentElement;
  root.setAttribute("data-world", "fleet");
  var mode = "system";
  try { mode = localStorage.getItem("fleet-ide-theme") || "system"; } catch (e) {}
  var dark = mode === "dark" || (mode === "system" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.setAttribute("data-theme", dark ? "dark" : "light");
})();
