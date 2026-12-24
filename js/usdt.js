(function () {
  "use strict";
  // Shows the USDT value next to OKB prices, using the real OKB-USDT spot price from OKX (via our backend).
  // Display only: every payment stays in OKB.
  var api = String(window.OKX_BUY_API || "").replace(/\/+$/, "");
  var rate = null, rateTime = null, source = null;
  var applying = false;

  function fmtUsdt(v) {
    if (!isFinite(v)) return "";
    if (v >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
    if (v >= 1) return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return v.toLocaleString("en-US", { maximumFractionDigits: 4 });
  }
  function tag(amountText) {
    var n = Number(String(amountText).replace(/,/g, ""));
    if (!isFinite(n) || rate == null) return null;
    var sp = document.createElement("span");
    sp.className = "usdt-eq";
    sp.setAttribute("data-usdt", "1");
    sp.title = "About " + fmtUsdt(n * rate) + " USDT at 1 OKB = " + rate + " USDT (" + source + ")";
    sp.textContent = " ≈ " + fmtUsdt(n * rate) + " USDT";
    return sp;
  }
  var NUM_OKB = /(^|[^\d.,])(\d[\d,]*(?:\.\d+)?)(\s*)OKB\b/;

  function apply() {
    if (applying || rate == null) return;
    applying = true;
    try {
      // 1. Text nodes like "0.7598 OKB" or "Buy now for 1.2 OKB".
      var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      var list = [], n;
      while ((n = w.nextNode())) list.push(n);
      list.forEach(function (node) {
        var p = node.parentNode;
        if (!p || /^(SCRIPT|STYLE|TEXTAREA|OPTION)$/.test(p.nodeName) || (p.classList && p.classList.contains("usdt-eq"))) return;
        if (p.closest && p.closest("input, textarea")) return;
        var v = node.nodeValue;
        var m = NUM_OKB.exec(v);
        if (!m) return;
        var end = m.index + m[0].length;
        var nx2 = node.nextSibling;
        if (end === v.length && nx2 && nx2.nodeType === 1 && nx2.classList.contains("usdt-eq")) return;
        var sp = tag(m[2]);
        if (!sp) return;
        var after = node.splitText(end);
        p.insertBefore(sp, after);
        // more prices in the same text node
        if (NUM_OKB.test(after.nodeValue)) { /* handled on next pass */ setTimeout(schedule, 0); }
      });
      // 2. Split markup like <b>0.7598</b> <span>OKB</span> or <b>0.7598 <span>OKB</span></b>.
      var els = document.querySelectorAll("span, b");
      Array.prototype.forEach.call(els, function (el) {
        if (el.classList.contains("usdt-eq") || el.querySelector(".usdt-eq")) return;
        var nx = el.nextSibling;
        if (nx && nx.nodeType === 1 && nx.classList.contains("usdt-eq")) return;
        if (el.children.length) return;
        if (!/^\s*OKB\s*$/.test(el.textContent)) return;
        var prev = el.previousSibling;
        while (prev && prev.nodeType === 3 && !prev.nodeValue.trim()) prev = prev.previousSibling;
        var txt = null;
        if (prev && prev.nodeType === 3) txt = prev.nodeValue;
        else if (prev && prev.nodeType === 1 && !prev.classList.contains("usdt-eq")) txt = prev.textContent;
        if (txt == null) {
          // OKB span inside a <b> that starts with the number
          var par = el.parentNode;
          if (par && par.firstChild && par.firstChild.nodeType === 3) txt = par.firstChild.nodeValue;
        }
        var m = txt && txt.match(/(\d[\d,]*(?:\.\d+)?)\s*$/);
        if (!m) return;
        var sp = tag(m[1]);
        if (sp) el.parentNode.insertBefore(sp, el.nextSibling);
      });
    } finally { applying = false; }
  }
  var scheduled = false;
  function schedule() { if (scheduled) return; scheduled = true; setTimeout(function () { scheduled = false; apply(); }, 0); }
  new MutationObserver(function () { if (!applying) schedule(); }).observe(document.body, { childList: true, subtree: true, characterData: true });

  function load() {
    if (!api) return;
    fetch(api + "/api/price/okb-usdt").then(function (r) { return r.json(); }).then(function (j) {
      if (j && j.ok && Number(j.price) > 0) { rate = Number(j.price); rateTime = j.time; source = j.source || "OKX"; apply(); }
    }).catch(function () {});
  }
  window.TNMUSDT = { rate: function () { return rate; }, time: function () { return rateTime; }, apply: apply };
  load();
  setInterval(load, 60000);
})();
