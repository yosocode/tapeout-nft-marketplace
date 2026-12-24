// Original procedural SVG art for the TapeOut NFT marketplace concept (circuit aesthetic).
// Deterministic: the same seed always draws the same artwork. Works in browser and Node.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TNMArt = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var PALETTES = {
    gold:   { a: "#f5a524", b: "#ffd27a", c: "#d98a0b", bg1: "#15110a", bg2: "#07070a" },
    copper: { a: "#e07a3f", b: "#ffb98a", c: "#a8501f", bg1: "#170f0b", bg2: "#07070a" },
    teal:   { a: "#2dd4bf", b: "#9af5e8", c: "#0f8f80", bg1: "#0a1514", bg2: "#07070a" },
    violet: { a: "#a78bfa", b: "#d8ccff", c: "#6d4fd1", bg1: "#110e1a", bg2: "#07070a" },
    ice:    { a: "#7cc4ff", b: "#cfe9ff", c: "#3a7fc1", bg1: "#0a1018", bg2: "#07070a" }
  };
  var PALETTE_NAMES = ["gold", "copper", "teal", "violet", "ice"];

  function hashStr(s) {
    var h = 2166136261 >>> 0;
    s = String(s);
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function rngFrom(seed) {
    var a = hashStr(seed) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(r, arr) { return arr[Math.floor(r() * arr.length)]; }
  function ri(r, a, b) { return a + Math.floor(r() * (b - a + 1)); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function traces(r, p, n) {
    var out = "";
    for (var i = 0; i < n; i++) {
      var side = ri(r, 0, 3), x, y, pts = [];
      if (side === 0) { x = 0; y = ri(r, 40, 560); }
      else if (side === 1) { x = 600; y = ri(r, 40, 560); }
      else if (side === 2) { x = ri(r, 40, 560); y = 0; }
      else { x = ri(r, 40, 560); y = 600; }
      pts.push([x, y]);
      var steps = ri(r, 2, 4);
      for (var s = 0; s < steps; s++) {
        var d = ri(r, 30, 110);
        if (side < 2) { x += (side === 0 ? d : -d); pts.push([x, y]); y += (r() < 0.5 ? d : -d) * (r() < 0.6 ? 1 : 0); y = Math.max(20, Math.min(580, y)); pts.push([x, y]); }
        else { y += (side === 2 ? d : -d); pts.push([x, y]); x += (r() < 0.5 ? d : -d); x = Math.max(20, Math.min(580, x)); pts.push([x, y]); }
      }
      var col = r() < 0.75 ? p.a : p.b;
      out += '<polyline points="' + pts.map(function (q) { return q[0].toFixed(0) + "," + q[1].toFixed(0); }).join(" ") + '" fill="none" stroke="' + col + '" stroke-width="' + (r() < 0.5 ? 2 : 3) + '" stroke-linejoin="round" opacity="' + (0.35 + r() * 0.45).toFixed(2) + '"/>';
      out += '<circle cx="' + x.toFixed(0) + '" cy="' + y.toFixed(0) + '" r="' + ri(r, 4, 7) + '" fill="#0a0a0d" stroke="' + col + '" stroke-width="2.5"/>';
    }
    return out;
  }

  function frame(p) {
    return '<rect x="14" y="14" width="572" height="572" rx="26" fill="none" stroke="' + p.c + '" stroke-width="3" opacity=".8"/>' +
      '<path d="M14 70V40a26 26 0 0 1 26-26h30M530 14h30a26 26 0 0 1 26 26v30M586 530v30a26 26 0 0 1-26 26h-30M70 586H40a26 26 0 0 1-26-26v-30" fill="none" stroke="' + p.b + '" stroke-width="6" stroke-linecap="round"/>';
  }

  // Collection emblems -------------------------------------------------
  function emblemCircuit(r, p) {
    var pins = "", n = 8;
    for (var i = 0; i < n; i++) {
      var o = 185 + i * 33;
      pins += '<rect x="' + o + '" y="140" width="14" height="34" rx="3" fill="' + p.b + '"/>' +
        '<rect x="' + o + '" y="426" width="14" height="34" rx="3" fill="' + p.b + '"/>' +
        '<rect x="140" y="' + o + '" width="34" height="14" rx="3" fill="' + p.b + '"/>' +
        '<rect x="426" y="' + o + '" width="34" height="14" rx="3" fill="' + p.b + '"/>';
    }
    var inner = "";
    var kind = ri(r, 0, 2);
    if (kind === 0) inner = '<path d="M250 240h50a60 60 0 0 1 0 120h-50z" fill="none" stroke="' + p.b + '" stroke-width="9"/><path d="M215 265h35M215 335h35M360 300h30" stroke="' + p.b + '" stroke-width="9"/>';
    else if (kind === 1) inner = '<path d="M240 240h110l-55 120z" fill="none" stroke="' + p.b + '" stroke-width="9" stroke-linejoin="round"/><circle cx="295" cy="378" r="11" fill="none" stroke="' + p.b + '" stroke-width="7"/>';
    else inner = '<path d="M225 300h150" stroke="' + p.b + '" stroke-width="9"/><circle cx="300" cy="300" r="34" fill="none" stroke="' + p.b + '" stroke-width="9"/><path d="M300 232v34M300 334v34" stroke="' + p.b + '" stroke-width="9"/>';
    return pins + '<rect x="170" y="170" width="260" height="260" rx="28" fill="#101015" stroke="' + p.a + '" stroke-width="7"/>' +
      '<circle cx="200" cy="200" r="9" fill="' + p.a + '"/>' + inner;
  }

  function emblemTape(r, p) {
    var holes = "";
    for (var i = 0; i < 9; i++) {
      var y = 120 + i * 42;
      holes += '<circle cx="300" cy="' + y + '" r="9" fill="#0a0a0d"/>';
      for (var c = 0; c < 4; c++) {
        if (r() < 0.55) holes += '<rect x="' + (190 + c * 26) + '" y="' + (y - 9) + '" width="16" height="18" rx="3" fill="#0a0a0d"/>';
        if (r() < 0.55) holes += '<rect x="' + (318 + c * 26) + '" y="' + (y - 9) + '" width="16" height="18" rx="3" fill="#0a0a0d"/>';
      }
    }
    return '<rect x="170" y="80" width="260" height="440" rx="18" fill="' + p.a + '" stroke="' + p.b + '" stroke-width="6"/>' +
      '<rect x="182" y="92" width="236" height="416" rx="12" fill="none" stroke="' + p.c + '" stroke-width="2" opacity=".7"/>' + holes +
      '<rect x="170" y="270" width="260" height="60" fill="' + p.c + '" opacity=".0"/>';
  }

  function emblemWeb(r, p) {
    var nodes = [], out = "";
    var count = ri(r, 6, 8);
    for (var i = 0; i < count; i++) {
      var ang = (Math.PI * 2 * i) / count + r() * 0.3;
      var rad = ri(r, 120, 165);
      nodes.push([300 + Math.cos(ang) * rad, 300 + Math.sin(ang) * rad]);
    }
    for (var j = 0; j < nodes.length; j++) {
      out += '<line x1="300" y1="300" x2="' + nodes[j][0].toFixed(1) + '" y2="' + nodes[j][1].toFixed(1) + '" stroke="' + p.a + '" stroke-width="4" opacity=".85"/>';
      var k = (j + 1) % nodes.length;
      out += '<line x1="' + nodes[j][0].toFixed(1) + '" y1="' + nodes[j][1].toFixed(1) + '" x2="' + nodes[k][0].toFixed(1) + '" y2="' + nodes[k][1].toFixed(1) + '" stroke="' + p.b + '" stroke-width="2.5" opacity=".6"/>';
    }
    nodes.forEach(function (q) {
      out += '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="' + ri(r, 13, 20) + '" fill="#101015" stroke="' + p.b + '" stroke-width="5"/>';
    });
    out += '<polygon points="300,238 354,269 354,331 300,362 246,331 246,269" fill="' + p.a + '" stroke="' + p.b + '" stroke-width="5"/>' +
      '<circle cx="300" cy="300" r="20" fill="#0a0a0d" opacity=".55"/>';
    return out;
  }

  function emblemWafer(r, p) {
    var lines = "", dies = "";
    for (var i = 1; i < 8; i++) { var o = 150 + i * 37.5; lines += '<line x1="' + o + '" y1="150" x2="' + o + '" y2="450"/><line x1="150" y1="' + o + '" x2="450" y2="' + o + '"/>'; }
    for (var gx = 0; gx < 8; gx++) for (var gy = 0; gy < 8; gy++) {
      var cx = 150 + gx * 37.5 + 18.75, cy = 150 + gy * 37.5 + 18.75;
      if (Math.hypot(cx - 300, cy - 300) < 140 && r() < 0.28) dies += '<rect x="' + (cx - 15) + '" y="' + (cy - 15) + '" width="30" height="30" fill="' + p.a + '" opacity=".85"/>';
    }
    return '<defs><clipPath id="wf"><circle cx="300" cy="300" r="160"/></clipPath></defs>' +
      '<circle cx="300" cy="300" r="168" fill="#15151c" stroke="' + p.b + '" stroke-width="6"/>' +
      '<g clip-path="url(#wf)"><rect x="140" y="140" width="320" height="320" fill="#1b1b24"/>' + dies +
      '<g stroke="' + p.c + '" stroke-width="2" opacity=".8">' + lines + '</g>' +
      '<path d="M270 452h60l-8 16h-44z" fill="#0a0a0d"/></g>' +
      '<circle cx="300" cy="300" r="160" fill="none" stroke="' + p.a + '" stroke-width="3"/>';
  }

  function emblemAgent(r, p) {
    var ant = ri(r, 0, 1) ? '<path d="M300 150v-40" stroke="' + p.b + '" stroke-width="8"/><circle cx="300" cy="100" r="14" fill="' + p.a + '"/>' : '<path d="M250 150l-30-40M350 150l30-40" stroke="' + p.b + '" stroke-width="8"/><circle cx="216" cy="104" r="12" fill="' + p.a + '"/><circle cx="384" cy="104" r="12" fill="' + p.a + '"/>';
    var eyes = ri(r, 0, 2);
    var eye = eyes === 0 ? '<rect x="228" y="235" width="144" height="44" rx="22" fill="' + p.a + '"/><rect x="250" y="247" width="40" height="20" rx="10" fill="#fff6df" opacity=".8"/>'
      : eyes === 1 ? '<circle cx="262" cy="258" r="24" fill="' + p.a + '"/><circle cx="338" cy="258" r="24" fill="' + p.a + '"/><circle cx="268" cy="252" r="8" fill="#fff6df"/><circle cx="344" cy="252" r="8" fill="#fff6df"/>'
      : '<path d="M236 262l26-18 26 18M312 262l26-18 26 18" fill="none" stroke="' + p.a + '" stroke-width="10" stroke-linecap="round"/>';
    var mouth = "";
    for (var i = 0; i < 5; i++) mouth += '<rect x="' + (250 + i * 21) + '" y="318" width="12" height="' + ri(r, 10, 26) + '" rx="3" fill="' + p.b + '"/>';
    return ant + '<rect x="196" y="150" width="208" height="220" rx="40" fill="#121218" stroke="' + p.a + '" stroke-width="7"/>' +
      '<rect x="170" y="225" width="26" height="60" rx="8" fill="' + p.c + '"/><rect x="404" y="225" width="26" height="60" rx="8" fill="' + p.c + '"/>' +
      eye + mouth +
      '<path d="M240 370v40h120v-40" fill="#121218" stroke="' + p.a + '" stroke-width="7"/>' +
      '<rect x="200" y="410" width="200" height="80" rx="22" fill="#121218" stroke="' + p.c + '" stroke-width="6"/>' +
      '<circle cx="300" cy="450" r="18" fill="' + p.a + '"/>';
  }

  var EMBLEMS = { circuit: emblemCircuit, tape: emblemTape, web: emblemWeb, wafer: emblemWafer, agent: emblemAgent };

  // nft: { seed, emblem, palette, label, tag }
  function nftSvg(nft) {
    var p = PALETTES[nft.palette] || PALETTES.gold;
    var r = rngFrom(nft.seed + "|" + nft.emblem);
    var id = "g" + hashStr(nft.seed).toString(36);
    var emblem = (EMBLEMS[nft.emblem] || emblemCircuit)(r, p);
    var glow = '<circle cx="300" cy="300" r="' + ri(r, 170, 220) + '" fill="' + p.a + '" opacity=".10"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600" role="img" aria-label="' + esc(nft.label || "TapeOut concept NFT") + '">' +
      '<defs><radialGradient id="' + id + '" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="' + p.bg1 + '"/><stop offset="1" stop-color="' + p.bg2 + '"/></radialGradient>' +
      '<pattern id="' + id + 'd" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.3" fill="' + p.a + '" opacity=".18"/></pattern></defs>' +
      '<rect width="600" height="600" fill="url(#' + id + ')"/><rect width="600" height="600" fill="url(#' + id + 'd)"/>' +
      traces(r, p, ri(r, 9, 14)) + glow + emblem + frame(p) +
      (nft.tag ? '<g><rect x="36" y="530" width="' + (nft.tag.length * 13 + 26) + '" height="34" rx="8" fill="#0a0a0d" opacity=".85" stroke="' + p.c + '"/><text x="49" y="553" font-family="ui-monospace,Menlo,Consolas,monospace" font-size="20" font-weight="700" fill="' + p.b + '">' + esc(nft.tag) + '</text></g>' : '') +
      '</svg>';
  }

  function dataUri(nft) { return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(nftSvg(nft)); }

  function logoSvg() {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0d0d12" stroke="#f5a524" stroke-width="3"/>' +
      '<path d="M6 20h12l6 8M58 44H46l-6-8M20 58V46l8-6M44 6v12l-8 6" stroke="#d98a0b" stroke-width="3" fill="none"/>' +
      '<path d="M20 18h24v8H36v22h-8V26h-8z" fill="#ffd27a"/><circle cx="18" cy="20" r="3" fill="#f5a524"/><circle cx="46" cy="44" r="3" fill="#f5a524"/></svg>';
  }

  function bannerSvg(emblem, palette, title) {
    var p = PALETTES[palette] || PALETTES.gold;
    var parts = "";
    for (var i = 0; i < 3; i++) {
      var svg = nftSvg({ seed: title + i, emblem: emblem, palette: palette });
      var inner = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
      parts += '<g transform="translate(' + (520 + i * 230) + ' ' + (i === 1 ? 20 : 60) + ') scale(' + (i === 1 ? 0.47 : 0.4) + ')">' + inner + '</g>';
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 300" width="1200" height="300"><defs><linearGradient id="b" x1="0" x2="1"><stop offset="0" stop-color="' + p.bg1 + '"/><stop offset="1" stop-color="' + p.bg2 + '"/></linearGradient></defs>' +
      '<rect width="1200" height="300" fill="url(#b)"/>' +
      '<g opacity=".5"><path d="M0 60h300l40 40h180M0 240h220l60-60h120M1200 150h-200l-40-40" stroke="' + p.a + '" stroke-width="3" fill="none"/></g>' +
      parts + '</svg>';
  }

  return { nftSvg: nftSvg, dataUri: dataUri, logoSvg: logoSvg, bannerSvg: bannerSvg, hashStr: hashStr, PALETTE_NAMES: PALETTE_NAMES, PALETTES: PALETTES };
});
