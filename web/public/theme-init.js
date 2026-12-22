// Set the look before the first paint.
(function () {
  var mode = "system";
  try {
    mode = JSON.parse(localStorage.getItem("stolos.theme")) || "system";
  } catch (e) {}
  var dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
})();
