(function () {
  "use strict";
  // Theme modes: Auto (follows the device setting), Dark (default), Light, Black (pure black).
  var KEY = "tnm.theme";
  var MODES = ["auto", "dark", "light", "black"];
  var pref = "dark";
  try { var s = localStorage.getItem(KEY); if (MODES.indexOf(s) >= 0) pref = s; } catch (e) {}
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
  function effective() { return pref === "auto" ? (mq && mq.matches ? "light" : "dark") : pref; }
  function apply() {
    var root = document.documentElement;
    root.setAttribute("data-theme", effective());
    root.setAttribute("data-theme-pref", pref);
    var sel = document.getElementById("themeSelect");
    if (sel && sel.value !== pref) sel.value = pref;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", { dark: "#0a0a0c", light: "#f6f6f8", black: "#000000" }[effective()]);
  }
  function set(p) {
    pref = MODES.indexOf(p) >= 0 ? p : "dark";
    try { localStorage.setItem(KEY, pref); } catch (e) {}
    apply();
  }
  if (mq) {
    var onChange = function () { if (pref === "auto") apply(); };
    if (mq.addEventListener) mq.addEventListener("change", onChange); else if (mq.addListener) mq.addListener(onChange);
  }
  window.addEventListener("storage", function (e) { if (e.key === KEY) { pref = MODES.indexOf(e.newValue) >= 0 ? e.newValue : "dark"; apply(); } });
  document.addEventListener("change", function (e) { if (e.target && e.target.id === "themeSelect") set(e.target.value); });
  document.addEventListener("DOMContentLoaded", apply);
  window.TNMTHEME = { set: set, pref: function () { return pref; }, effective: effective };
  apply();
})();
