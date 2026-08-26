/* =========================================================
   Bug Mug — alternância de tema
   Compartilhado entre index.html (home) e editor.html.
   ========================================================= */
(function () {
  "use strict";
  var themeToggle = document.getElementById("themeToggle");
  if (!themeToggle) return;
  themeToggle.addEventListener("click", function () {
    var root = document.documentElement;
    var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("bugmug-theme", next); } catch (e) {}
  });
})();
