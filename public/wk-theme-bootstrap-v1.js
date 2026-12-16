/* Restore the existing theme before the application stylesheet can paint. */
(function () {
  var theme = "dark";
  try {
    if (localStorage.getItem("wk-theme") === "light") theme = "light";
  } catch (_) { /* Storage may be unavailable. Preserve the default. */ }
  document.documentElement.setAttribute("data-wk-theme", theme);
  // Temporary boot presentation only; retain the real semantic fallback on failure.
  document.documentElement.setAttribute("data-wk-booting", "");
  setTimeout(function () { document.documentElement.removeAttribute("data-wk-booting"); }, 8000);
})();
