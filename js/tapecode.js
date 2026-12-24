(function () {
  "use strict";
  // TapeCode-Test1 (X Layer, chain 196): real ERC-721 tokens read from X Layer.
  // Read-only. No transaction or signature is ever requested here.
  var NFT = "0x0e91460D6823C711643e650A9a4C0cc21DE41614";
  var CHAIN_ID = 196;
  var RPCS = ["https://rpc.xlayer.tech", "https://xlayerrpc.okx.com", "https://xlayer.drpc.org"];
  var OKX = "https://web3.okx.com/nft/collection/xlayer/tapecode-test1";
  var DEAD = "0x000000000000000000000000000000000000dead";
  var TOTAL = 10000;
  var PAGE = 24;
  // TapeOutMarketplaceOKB is written and tested locally but NOT deployed.
  // Set this to the deployed address only after a real X Layer deployment.
  var MARKETPLACE = null;

  var S = {
    snap: null, snapPromise: null, snapError: null,
    tokens: {}, // id -> {owner, uri, meta, metaError, loading}
    page: 1, q: "", hideBurned: true, mineOnly: false,
    okb: {}, // connected wallet OKB balance text
    scan: null
  };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function short(a) { return a ? a.slice(0, 6) + "…" + a.slice(-4) : ""; }
  function pad(n) { return BigInt(n).toString(16).padStart(64, "0"); }
  function isId(x) { var n = Number(x); return /^\d+$/.test(String(x)) && n >= 1 && n <= TOTAL; }

  var rpcIdx = 0;
  function rpcBatch(calls) {
    var body = calls.map(function (c, i) { return { jsonrpc: "2.0", id: i, method: "eth_call", params: [{ to: c.to || NFT, data: c.data }, "latest"] }; });
    function attempt(k) {
      var url = RPCS[(rpcIdx + k) % RPCS.length];
      return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body.length === 1 ? body[0] : body) })
        .then(function (r) { if (!r.ok) throw new Error("rpc " + r.status); return r.json(); })
        .then(function (j) {
          var arr = Array.isArray(j) ? j : [j];
          var out = new Array(calls.length);
          arr.forEach(function (x) { out[x.id] = x; });
          return out;
        })
        .catch(function (e) { if (k + 1 < RPCS.length) return attempt(k + 1); throw e; });
    }
    return attempt(0);
  }
  function decodeString(hex) {
    if (!hex || hex === "0x") return "";
    var b = hex.slice(2);
    var len = parseInt(b.slice(64, 128), 16);
    var data = b.slice(128, 128 + len * 2);
    var bytes = new Uint8Array(data.length / 2);
    for (var i = 0; i < bytes.length; i++) bytes[i] = parseInt(data.substr(i * 2, 2), 16);
    return new TextDecoder().decode(bytes);
  }
  function addrOf(hex) { return hex && hex.length >= 66 ? ("0x" + hex.slice(-40)).toLowerCase() : null; }

  function tok(id) { return S.tokens[id] || (S.tokens[id] = {}); }

  // Live ownerOf for a list of ids (batches of 10, the public RPC batch limit).
  function refreshOwners(ids) {
    var chunks = [];
    for (var i = 0; i < ids.length; i += 10) chunks.push(ids.slice(i, i + 10));
    return chunks.reduce(function (p, ch) {
      return p.then(function () {
        return rpcBatch(ch.map(function (id) { return { data: "0x6352211e" + pad(id) }; })).then(function (res) {
          ch.forEach(function (id, k) { var a = res[k] && addrOf(res[k].result); if (a) { tok(id).owner = a; tok(id).ownerLive = true; } });
        });
      });
    }, Promise.resolve());
  }

  function loadMeta(ids) {
    var need = ids.filter(function (id) { var t = tok(id); return !t.meta && !t.metaLoading; });
    if (!need.length) return Promise.resolve();
    need.forEach(function (id) { tok(id).metaLoading = true; });
    var chunks = [];
    for (var i = 0; i < need.length; i += 10) chunks.push(need.slice(i, i + 10));
    return chunks.reduce(function (p, ch) {
      return p.then(function () {
        return rpcBatch(ch.map(function (id) { return { data: "0xc87b56dd" + pad(id) }; })).then(function (res) {
          return Promise.all(ch.map(function (id, k) {
            var t = tok(id);
            var uri = res[k] && res[k].result ? decodeString(res[k].result) : "";
            t.uri = uri;
            if (!uri) { t.metaLoading = false; t.metaError = "tokenURI unavailable"; return null; }
            return fetch(uri).then(function (r) { if (!r.ok) throw new Error("metadata " + r.status); return r.json(); })
              .then(function (m) { t.meta = m; t.metaLoading = false; })
              .catch(function (e) { t.metaLoading = false; t.metaError = String(e.message || e); });
          }));
        }).catch(function () { ch.forEach(function (id) { tok(id).metaLoading = false; tok(id).metaError = "X Layer RPC unavailable"; }); });
      });
    }, Promise.resolve());
  }

  function loadSnapshot() {
    if (S.snapPromise) return S.snapPromise;
    S.snapPromise = fetch("data/tapecode-owners.json").then(function (r) { if (!r.ok) throw new Error("snapshot " + r.status); return r.json(); })
      .then(function (j) { S.snap = j; return j; })
      .catch(function (e) { S.snapError = String(e.message || e); return null; });
    return S.snapPromise;
  }
  function snapOwner(id) { return S.snap ? "0x" + S.snap.owners[id - S.snap.firstTokenId] : null; }
  function ownerOfCached(id) { var t = S.tokens[id]; return (t && t.owner) || snapOwner(id); }

  function snapshotStats() {
    if (!S.snap) return null;
    var owners = {}, burned = 0;
    S.snap.owners.forEach(function (o) { if ("0x" + o === DEAD) burned++; else owners[o] = 1; });
    return { owners: Object.keys(owners).length, burned: burned, live: S.snap.count - burned };
  }

  function readOkb(addr) {
    if (!addr) return Promise.resolve();
    var body = [{ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [addr, "latest"] }];
    return fetch(RPCS[0], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body[0]) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var v = BigInt(j.result);
        var whole = v / 10n ** 18n, frac = (v % 10n ** 18n).toString().padStart(18, "0").slice(0, 4);
        S.okb[addr.toLowerCase()] = whole.toString() + "." + frac;
      }).catch(function () { S.okb[addr.toLowerCase()] = "unavailable"; });
  }

  // ---------- rendering helpers ----------
  var rerender = function () {};
  var pending = false;
  function scheduleRender() { if (pending) return; pending = true; setTimeout(function () { pending = false; rerender(); }, 60); }

  function imgHtml(id, cls) {
    var t = tok(id);
    if (t.meta && t.meta.image) return '<img class="' + (cls || "") + '" src="' + esc(t.meta.image) + '" alt="' + esc(t.meta.name || ("TapeCode-Test1 #" + id)) + '" loading="lazy" />';
    if (t.metaError) return '<div class="tc-ph ' + (cls || "") + '"><span>#' + id + '</span><small>Image unavailable</small></div>';
    return '<div class="tc-ph loading ' + (cls || "") + '"><span>#' + id + '</span></div>';
  }
  function ownerLabel(o, me) {
    if (!o) return "…";
    if (o === DEAD) return "Burned (0x…dEaD)";
    if (me && o === me.toLowerCase()) return "You";
    return short(o);
  }

  function statusBox() {
    return '<div class="tc-status" data-testid="tc-market-status"><b>OKB trading on this site: not live yet.</b> ' +
      'The TapeOutMarketplaceOKB contract is written and tested, but it is <b>not deployed</b> on X Layer, so the List, Buy and Offer buttons on item pages are disabled. ' +
      'Listings on OKX belong to OKX\'s own marketplace contracts. They <b>cannot be bought through our contract</b> or on this site.</div>';
  }

  function okbButtons(kind, id) {
    var live = !!MARKETPLACE;
    var dis = live ? "" : " disabled";
    var tag = live ? "" : ' <span class="pill pill-example">Not live</span>';
    if (kind === "owner") {
      return '<button class="btn btn-primary btn-block" data-testid="tc-list-btn"' + dis + '>List for sale in OKB</button>' +
        '<p class="small muted">Listing keeps the NFT in your wallet until it sells. You would first approve the marketplace for this NFT.</p>';
    }
    return '<div class="tc-actions"><button class="btn btn-primary" data-testid="tc-buy-btn"' + dis + '>Buy now with OKB</button>' +
      '<button class="btn btn-outline" data-testid="tc-offer-btn"' + dis + '>Make offer in OKB</button></div>' +
      '<p class="small muted">Price: <b>Not listed on this site</b>' + tag + '</p>';
  }

  function card(id, me) {
    var o = ownerOfCached(id);
    var burned = o === DEAD;
    return '<article class="nft-card tc-card" data-testid="tc-card" data-id="' + id + '">' +
      '<a class="thumb" href="#/tapecode/' + id + '">' + imgHtml(id) + '<span class="corner">' + (burned ? '<span class="pill pill-example">Burned</span>' : (me && o === me.toLowerCase() ? '<span class="pill pill-you">Yours</span>' : '')) + '</span></a>' +
      '<div class="body"><a class="nft-col" href="#/collection/tapecode-test1">TapeCode-Test1</a>' +
      '<a class="nft-name" href="#/tapecode/' + id + '">TapeCode-Test1 #' + id + '</a>' +
      '<div class="nft-meta"><div><small>OKB price</small><span class="muted small">Not listed here</span></div>' +
      '<div style="text-align:right"><small>Owner</small><span class="small mono" data-testid="tc-card-owner">' + esc(ownerLabel(o, me)) + '</span></div></div></div></article>';
  }

  function filteredIds(me) {
    var ids = [];
    var q = S.q.trim().replace(/^#/, "");
    if (S.mineOnly && me) {
      var mine = me.toLowerCase();
      for (var i = 1; i <= TOTAL; i++) if (ownerOfCached(i) === mine) ids.push(i);
      if (q && /^\d+$/.test(q)) ids = ids.filter(function (x) { return String(x).indexOf(q) >= 0; });
      return ids;
    }
    if (q && /^\d+$/.test(q)) {
      for (var j = 1; j <= TOTAL; j++) if (String(j).indexOf(q) === 0) ids.push(j);
    } else {
      for (var k = 1; k <= TOTAL; k++) ids.push(k);
    }
    if (S.hideBurned) ids = ids.filter(function (x) { return ownerOfCached(x) !== DEAD; });
    return ids;
  }

  function loadVisible(ids) {
    var key = ids.join(",");
    if (S.lastVisible === key) return;
    S.lastVisible = key;
    Promise.all([refreshOwners(ids).catch(function () {}), loadMeta(ids)]).then(scheduleRender);
  }

  function tcBannerImgs() {
    return [1, 1147, 2042, 4600, 7794, 9238, 9300, 2].map(function (id) { return imgHtml(id); }).join("");
  }

  function collectionView(me) {
    if (!S.bannerRequested) {
      S.bannerRequested = true;
      loadSnapshot().then(function () { scheduleRender(); return loadMeta([1, 1147, 2042, 4600, 7794, 9238, 9300, 2]); }).then(scheduleRender);
    }
    if (me && S.okb[me.toLowerCase()] == null) { S.okb[me.toLowerCase()] = "…"; readOkb(me).then(scheduleRender); }
    var st = snapshotStats();
    var ids = S.snap ? filteredIds(me) : [];
    var pages = Math.max(1, Math.ceil(ids.length / PAGE));
    if (S.page > pages) S.page = pages;
    var vis = ids.slice((S.page - 1) * PAGE, S.page * PAGE);
    if (S.snap && vis.length) loadVisible(vis);
    var grid;
    if (!S.snap && !S.snapError) grid = '<p class="empty">Loading TapeCode-Test1 from X Layer…</p>';
    else if (S.snapError) grid = '<p class="empty">Could not load the token index (' + esc(S.snapError) + '). Open an item by number, for example <a href="#/tapecode/1">#1</a>.</p>';
    else if (!vis.length) grid = '<p class="empty">' + (S.mineOnly ? (me ? "This wallet does not own any TapeCode-Test1 NFTs (checked against X Layer owners)." : "Connect your wallet to see your TapeCode-Test1 NFTs.") : "No tokens match.") + '</p>';
    else grid = '<div class="nft-grid" data-testid="tc-grid">' + vis.map(function (id) { return card(id, me); }).join("") + '</div>';
    var pager = ids.length > PAGE ? '<div class="tc-pager"><button class="btn" data-action="tc-page" data-dir="-1"' + (S.page <= 1 ? " disabled" : "") + '>← Previous</button>' +
      '<span class="small muted" data-testid="tc-page">Page ' + S.page + ' of ' + pages + '</span>' +
      '<button class="btn" data-action="tc-page" data-dir="1"' + (S.page >= pages ? " disabled" : "") + '>Next →</button></div>' : "";
    return '<div class="col-page tc-page" data-testid="tc-collection"><div class="col-banner"><div class="bg">' + tcBannerImgs() + '</div></div>' +
      '<div class="col-info"><div class="col-ava">' + imgHtml(1) + '</div>' +
      '<div class="col-title"><div><h1>TapeCode-Test1</h1><div class="col-sub"><span class="pill pill-real">Real collection · X Layer</span><span>ERC-721 · TCT1</span><span>· <a class="mono" href="https://www.oklink.com/x-layer/token/' + NFT + '" target="_blank" rel="noopener">' + short(NFT) + '</a></span></div></div>' +
      '<div class="col-stats"><div><small>Items</small><b>10,000</b></div><div><small>Owners</small><b data-testid="tc-owners">' + (st ? st.owners.toLocaleString("en-US") : "…") + '</b></div><div><small>Burned</small><b>' + (st ? st.burned.toLocaleString("en-US") : "…") + '</b></div><div><small>OKB floor (this site)</small><b class="small">Not live</b></div>' +
      (me ? '<div><small>Your OKB · X Layer</small><b data-testid="tc-okb">' + esc(S.okb[me.toLowerCase()] || "…") + '</b></div>' : "") + '</div></div>' +
      '<p class="col-desc">Real TapeCode-Test1 NFTs on X Layer. Token numbers, owners and metadata (images and traits) are read live from the X Layer contract and nft.taperelay.com. <a href="' + OKX + '" target="_blank" rel="noopener">View on OKX ↗</a></p>' +
      statusBox() + '</div>' +
      '<div class="col-content"><div class="explore-bar tc-bar">' +
      '<input type="search" id="tcQ" placeholder="Search by token number, e.g. 1147" value="' + esc(S.q) + '" aria-label="Search TapeCode-Test1 by token number" data-testid="tc-search" />' +
      '<span class="count" data-testid="tc-count">' + ids.length.toLocaleString("en-US") + ' items</span>' +
      '<div class="status-tabs"><button class="' + (S.hideBurned ? " on" : "") + '" data-action="tc-burned">' + (S.hideBurned ? "Burned hidden" : "Burned shown") + '</button>' +
      '<button class="' + (S.mineOnly ? "on" : "") + '" data-action="tc-mine" data-testid="tc-mine">Owned by me</button></div></div>' +
      grid + pager +
      '<p class="small muted" style="margin-top:14px">Owners on each card are re-read live from X Layer. "Owned by me" uses an owner snapshot' + (S.snap ? " from block " + S.snap.snapshotBlock.toLocaleString("en-US") : "") + ' to find token numbers, then checks them live.</p></div></div>';
  }

  function itemView(id, me) {
    id = Number(id);
    if (!isId(id)) return '<p class="empty">TapeCode-Test1 token numbers go from 1 to 10,000. <a href="#/collection/tapecode-test1">Back to collection</a></p>';
    var t = tok(id);
    if (!t.itemRequested) {
      t.itemRequested = true;
      Promise.all([refreshOwners([id]).catch(function () { t.ownerError = true; }), loadMeta([id])]).then(scheduleRender);
      loadSnapshot();
    }
    if (me && S.okb[me.toLowerCase()] == null) { S.okb[me.toLowerCase()] = "…"; readOkb(me).then(scheduleRender); }
    var o = t.owner || null;
    var mine = !!(me && o && o === me.toLowerCase());
    var burned = o === DEAD;
    var m = t.meta;
    var traits = m && Array.isArray(m.attributes) ? m.attributes : [];
    var name = m && m.name ? m.name : "TapeCode-Test1 #" + id;
    var more = [];
    for (var k = 1; k <= 6; k++) { var x = id + k > TOTAL ? id + k - TOTAL : id + k; more.push(x); }
    loadMeta(more).then(function () { if (more.some(function (x) { return !tok(x).owner; })) return refreshOwners(more).catch(function () {}); }).then(scheduleRender);
    return '<div class="detail tc-detail" data-testid="tc-item">' +
      '<div class="detail-art"><div class="art-frame">' + imgHtml(id) + '</div></div>' +
      '<div class="detail-main">' +
      '<a class="nft-col" href="#/collection/tapecode-test1">TapeCode-Test1</a> <span class="pill pill-real">Real · X Layer</span>' +
      '<h1 data-testid="tc-name">' + esc(name) + '</h1>' +
      '<p class="muted">Owned by <span class="mono" data-testid="tc-owner">' + esc(t.owner ? ownerLabel(o, me) : (t.ownerError ? "Could not read owner" : "Reading from X Layer…")) + '</span>' + (t.ownerLive ? ' <span class="small muted">(live from X Layer)</span>' : '') + '</p>' +
      '<div class="panel price-panel" data-testid="tc-trade">' +
      (burned ? '<p>This NFT was burned (held by 0x…dEaD) and cannot be traded.</p>' :
        (!me ? '<p class="muted">Connect your wallet to see trading options.</p> ' + okbButtons(mine ? "owner" : "other", id) :
          okbButtons(mine ? "owner" : "other", id))) +
      (me ? '<p class="small muted">Your OKB on X Layer: <b data-testid="tc-okb">' + esc(S.okb[me.toLowerCase()] || "…") + '</b></p>' : "") +
      statusBox() + '</div>' +
      (m && m.description ? '<details class="acc"><summary>Description</summary><div class="acc-body"><p>' + esc(m.description) + '</p></div></details>' : "") +
      '<details class="acc" open><summary>Traits</summary><div class="acc-body"><div class="traits" data-testid="tc-traits">' +
      (traits.length ? traits.map(function (a) { return '<div class="trait"><small>' + esc(a.trait_type) + '</small><b>' + esc(a.value) + '</b></div>'; }).join("") : '<p class="muted small">' + (t.metaError ? "Metadata unavailable: " + esc(t.metaError) : "Loading traits…") + '</p>') +
      '</div></div></details>' +
      '<details class="acc" open><summary>Details</summary><div class="acc-body"><table class="table kv"><tbody>' +
      '<tr><td>Contract</td><td class="mono"><a href="https://www.oklink.com/x-layer/token/' + NFT + '" target="_blank" rel="noopener">' + NFT + '</a></td></tr>' +
      '<tr><td>Token ID</td><td>' + id + '</td></tr><tr><td>Chain</td><td>X Layer (chain ID 196)</td></tr><tr><td>Token standard</td><td>ERC-721</td></tr>' +
      '<tr><td>Metadata</td><td>' + (t.uri ? '<a class="mono" href="' + esc(t.uri) + '" target="_blank" rel="noopener">tokenURI ↗</a>' : "…") + '</td></tr>' +
      (m && m.external_url ? '<tr><td>Netlist</td><td><a href="' + esc(m.external_url) + '" target="_blank" rel="noopener">View netlist ↗</a></td></tr>' : "") +
      '<tr><td>OKX collection</td><td><a href="' + OKX + '" target="_blank" rel="noopener">TapeCode-Test1 on OKX ↗</a></td></tr>' +
      '</tbody></table></div></details>' +
      '</div></div>' +
      '<div class="sec-head"><h2>More from TapeCode-Test1</h2><a href="#/collection/tapecode-test1">View collection →</a></div>' +
      '<div class="nft-grid">' + more.map(function (x) { return card(x, me); }).join("") + '</div>';
  }

  function featuredStrip() {
    loadSnapshot();
    loadMeta([1147, 2042, 4600, 7794]).then(scheduleRender);
    return '<a class="tc-feature" href="#/collection/tapecode-test1" data-testid="tc-feature"><div class="tc-feature-imgs">' + [1147, 2042, 4600, 7794].map(function (id) { return imgHtml(id); }).join("") + '</div>' +
      '<div class="tc-feature-text"><span class="pill pill-real">Real collection · X Layer</span><h2>TapeCode-Test1</h2>' +
      '<p>10,000 real NFTs read live from X Layer. OKB buy and sell on this site is planned through our own marketplace contract, which is <b>not deployed yet</b>.</p>' +
      '<span class="btn btn-primary">Open TapeCode-Test1</span></div></a>';
  }

  function collectionCard() {
    loadMeta([2042]).then(scheduleRender);
    return '<a class="col-card" href="#/collection/tapecode-test1" data-testid="tc-col-card"><div class="banner">' + [1147, 2042, 4600].map(function (id) { return imgHtml(id); }).join("") + '</div>' +
      '<div class="cc-body">' + imgHtml(2042, "cc-ava") + '<h3>TapeCode-Test1</h3><span class="small muted">Real collection · X Layer · OKB</span>' +
      '<div class="col-stats-row"><div><small>Chain</small><b>X Layer</b></div><div><small>OKB trading</small><b>Not live</b></div><div><small>Items</small><b>10,000</b></div></div></div></a>';
  }

  function handleAction(act, el) {
    if (act === "tc-page") { S.page = Math.max(1, S.page + Number(el.dataset.dir)); rerender(); window.scrollTo(0, 300); return true; }
    if (act === "tc-burned") { S.hideBurned = !S.hideBurned; S.page = 1; rerender(); return true; }
    if (act === "tc-mine") { S.mineOnly = !S.mineOnly; S.page = 1; rerender(); return true; }
    return false;
  }
  function handleInput(e) {
    if (e.target.id !== "tcQ") return false;
    S.q = e.target.value; S.page = 1;
    var pos = e.target.selectionStart;
    rerender();
    var q = document.getElementById("tcQ"); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (x) {} }
    return true;
  }

  window.TCT = {
    NFT: NFT, CHAIN_ID: CHAIN_ID, MARKETPLACE: MARKETPLACE,
    setRenderer: function (fn) { rerender = fn; },
    collectionView: collectionView, itemView: itemView, featuredStrip: featuredStrip, collectionCard: collectionCard,
    handleAction: handleAction, handleInput: handleInput,
    _state: S
  };
})();
