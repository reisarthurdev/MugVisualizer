/* =========================================================
   Bug Mug — i18n
   Carrega o JSON do idioma selecionado e aplica em qualquer
   elemento com data-i18n / data-i18n-title / data-i18n-aria-label.
   Exposto como window.I18N para o script.js usar em textos
   gerados dinamicamente (nomes de camada, alerts, etc).
   ========================================================= */

(function () {
  "use strict";

  var LOCALES = { "pt-br": "i18n/pt-br.json", "en-us": "i18n/en-us.json" };
  var DEFAULT_LOCALE = "pt-br";
  var HTML_LANG = { "pt-br": "pt-BR", "en-us": "en-US" };

  var dict = {};
  var currentLocale = DEFAULT_LOCALE;

  function t(key, fallback) {
    if (dict && Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
    return fallback !== undefined ? fallback : key;
  }

  function applyTranslations() {
    document.documentElement.setAttribute("lang", HTML_LANG[currentLocale] || "pt-BR");

    var titleEl = document.querySelector("title[data-i18n]");
    if (titleEl) document.title = t(titleEl.getAttribute("data-i18n"), document.title);

    var descEl = document.querySelector('meta[name="description"][data-i18n]');
    if (descEl) descEl.setAttribute("content", t(descEl.getAttribute("data-i18n"), descEl.getAttribute("content")));

    Array.prototype.forEach.call(document.querySelectorAll("[data-i18n]"), function (el) {
      if (el.tagName === "TITLE" || el.tagName === "META") return;
      el.textContent = t(el.getAttribute("data-i18n"), el.textContent);
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-i18n-title]"), function (el) {
      el.setAttribute("title", t(el.getAttribute("data-i18n-title"), el.getAttribute("title")));
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-i18n-aria-label]"), function (el) {
      el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria-label"), el.getAttribute("aria-label")));
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-i18n-alt]"), function (el) {
      el.setAttribute("alt", t(el.getAttribute("data-i18n-alt"), el.getAttribute("alt")));
    });
    Array.prototype.forEach.call(document.querySelectorAll("[data-lang]"), function (el) {
      el.classList.toggle("is-active", el.getAttribute("data-lang") === currentLocale);
    });

    document.dispatchEvent(new CustomEvent("i18n:changed", { detail: { locale: currentLocale } }));
  }

  function loadLocale(locale) {
    var resolved = LOCALES[locale] ? locale : DEFAULT_LOCALE;
    return fetch(LOCALES[resolved])
      .then(function (res) { return res.json(); })
      .then(function (json) {
        dict = json;
        currentLocale = resolved;
        try { localStorage.setItem("bugmug-lang", currentLocale); } catch (e) {}
        applyTranslations();
      })
      .catch(function (err) { console.warn("i18n: falha ao carregar traduções", err); });
  }

  function setLocale(locale) {
    if (locale === currentLocale) return;
    loadLocale(locale);
  }

  var saved;
  try { saved = localStorage.getItem("bugmug-lang"); } catch (e) {}

  window.I18N = { t: t, setLocale: setLocale, getLocale: function () { return currentLocale; } };

  loadLocale(saved || DEFAULT_LOCALE);

  var toggle = document.getElementById("langToggle");
  var dropdown = document.getElementById("langDropdown");
  if (toggle && dropdown) {
    var CLOSE_MS = 180; // precisa bater com a duração da transição no CSS
    var closeTimer = null;

    function openDropdown() {
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
      dropdown.removeAttribute("hidden");
      /* remove o "hidden" primeiro, e só no quadro seguinte soma a
         classe que anima — assim o navegador tem a chance de pintar
         o estado inicial (opacity:0) antes de animar pra opacity:1 */
      requestAnimationFrame(function () {
        dropdown.classList.add("is-open");
      });
      toggle.setAttribute("aria-expanded", "true");
    }
    function closeDropdown() {
      if (dropdown.hasAttribute("hidden")) return;
      dropdown.classList.remove("is-open");
      toggle.setAttribute("aria-expanded", "false");
      if (closeTimer) clearTimeout(closeTimer);
      closeTimer = setTimeout(function () {
        dropdown.setAttribute("hidden", "");
        closeTimer = null;
      }, CLOSE_MS);
    }

    toggle.addEventListener("click", function (e) {
      e.stopPropagation();
      if (dropdown.hasAttribute("hidden")) openDropdown();
      else closeDropdown();
    });
    Array.prototype.forEach.call(dropdown.querySelectorAll("[data-lang]"), function (btn) {
      btn.addEventListener("click", function () {
        setLocale(btn.getAttribute("data-lang"));
        closeDropdown();
      });
    });
    document.addEventListener("click", function (e) {
      if (!dropdown.contains(e.target) && e.target !== toggle) closeDropdown();
    });
  }
})();
