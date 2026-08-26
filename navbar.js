/* =========================================================
   Bug Mug — navbar some ao rolar pra baixo, volta ao rolar pra cima
   Compartilhado entre index.html e editor.html.
   ========================================================= */
(function () {
  "use strict";
  var navbar = document.querySelector(".navbar");
  if (!navbar) return;

  var lastY = window.scrollY || 0;
  var ticking = false;
  var HIDE_AFTER = 80; // só começa a esconder depois de rolar um pouco (evita tremer no topo)

  function onScroll() {
    var y = window.scrollY || 0;
    var goingDown = y > lastY;

    if (y <= HIDE_AFTER) {
      navbar.classList.remove("is-hidden");
    } else if (goingDown) {
      navbar.classList.add("is-hidden");
    } else {
      navbar.classList.remove("is-hidden");
    }

    lastY = y;
    ticking = false;
  }

  window.addEventListener("scroll", function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(onScroll);
  }, { passive: true });
})();
