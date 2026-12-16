/* Restore the existing theme before the application stylesheet can paint. */
(function () {
  var theme = "dark";
  try {
    if (localStorage.getItem("wk-theme") === "light") theme = "light";
  } catch (_) { /* Storage may be unavailable. Preserve the default. */ }
  document.documentElement.setAttribute("data-wk-theme", theme);
})();
