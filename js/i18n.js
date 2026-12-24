(function () {
  "use strict";
  // English / Chinese UI switch. The site is written in English; in Chinese mode the rendered text is
  // translated from a phrase dictionary (exact phrases, then patterns for phrases with numbers or names).
  var KEY = "tnm.lang";
  var lang = "en";
  try { lang = localStorage.getItem(KEY) === "zh" ? "zh" : "en"; } catch (e) {}
  var origText = new WeakMap();
  var origAttr = new WeakMap();
  var applying = false;

  var D = window.TNM_ZH || {};
  var P = window.TNM_ZH_PATTERNS || [];

  function translate(s) {
    var t = s.trim();
    if (!t) return s;
    var z = D[t];
    if (z == null) {
      for (var i = 0; i < P.length; i++) {
        var m = t.match(P[i][0]);
        if (m) { z = P[i][1].replace(/\$(\d)/g, function (_, n) { var v = m[Number(n)]; if (v == null) return ""; return D[v] != null ? D[v] : v; }); break; }
      }
    }
    if (z == null) return s;
    return s.slice(0, s.indexOf(t)) + z + s.slice(s.indexOf(t) + t.length);
  }

  var ATTRS = ["placeholder", "title", "aria-label"];
  function walk(root, toZh) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    var nodes = [];
    if (root.nodeType === 1) nodes.push(root);
    var n;
    while ((n = w.nextNode())) nodes.push(n);
    nodes.forEach(function (node) {
      if (node.nodeType === 3) {
        var p = node.parentNode;
        if (p && /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName)) return;
        if (toZh) {
          var base = origText.has(node) ? origText.get(node) : node.nodeValue;
          var tr = translate(base);
          if (tr !== base) { if (!origText.has(node)) origText.set(node, base); if (node.nodeValue !== tr) node.nodeValue = tr; }
          else if (origText.has(node) && node.nodeValue !== base) node.nodeValue = base;
        } else if (origText.has(node)) {
          node.nodeValue = origText.get(node); origText.delete(node);
        }
      } else if (node.nodeType === 1) {
        ATTRS.forEach(function (a) {
          if (!node.hasAttribute(a)) return;
          var store = origAttr.get(node) || {};
          if (toZh) {
            var base = store[a] != null ? store[a] : node.getAttribute(a);
            var tr = translate(base);
            if (tr !== base) { store[a] = base; origAttr.set(node, store); if (node.getAttribute(a) !== tr) node.setAttribute(a, tr); }
          } else if (store[a] != null) {
            node.setAttribute(a, store[a]); delete store[a];
          }
        });
      }
    });
  }

  function buttons() {
    document.querySelectorAll("#langSwitch button").forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-lang") === lang); });
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  }
  function apply() {
    if (applying) return;
    applying = true;
    try { walk(document.body, lang === "zh"); buttons(); } finally { applying = false; }
  }
  function setLang(l) {
    lang = l === "zh" ? "zh" : "en";
    try { localStorage.setItem(KEY, lang); } catch (e) {}
    apply();
    if (window.__tnmRender) window.__tnmRender();
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("#langSwitch button");
    if (b) setLang(b.getAttribute("data-lang"));
  });
  var scheduled = false;
  new MutationObserver(function () {
    if (applying || lang !== "zh" || scheduled) return;
    scheduled = true;
    setTimeout(function () { scheduled = false; apply(); }, 0);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });

  window.TNMI18N = { setLang: setLang, lang: function () { return lang; }, translate: translate, apply: apply };
  apply();
})();
