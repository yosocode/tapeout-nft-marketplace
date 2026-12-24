(function () {
  "use strict";
  // Real TapeCode-Test1 activity read from X Layer event logs.
  // Read-only: never requests a transaction or signature.
  var T = window.TCT;
  var esc = T.esc, short = T.short;
  var NFT = T.NFT.toLowerCase();
  var MK = T.MARKETPLACE.toLowerCase();
  var RPCS = ["https://rpc.xlayer.tech", "https://xlayerrpc.okx.com", "https://xlayer.drpc.org"];
  var DEAD = "0x000000000000000000000000000000000000dead";
  var ZERO = "0x0000000000000000000000000000000000000000";
  var MK_DEPLOY_BLOCK = 79332905;
  var PAGE = 50;
  var REFRESH_MS = 30000;

  var TOPICS = {
    transfer: "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
    listed: "0x50955776c5778c3b7d968d86d8c51fb6b29a7a74c20866b533268e209fc08343",
    updated: "0x12c99cd0f6fcebd91334e20ecf2e71f6736c34eca3ff26e6b2d767cff812db39",
    cancelled: "0x8e25282255ab31897df2b0456bb993ac7f84d376861aefd84901d2d63a7428a2",
    sold: "0xa70b1a854695e7921b122988e216d3a6cd10ed799017c67b1ff231967e6bf56d",
    offer: "0xcfc9da40c3d67a799ad91e4c52c70c9caac1c951d4854f9446e2dfe67069643e",
    offerCancelled: "0xe2dc0bfd2fc658db980184c3f7c091c2f886874e896043b562d5099c8d95b1dd",
    offerAccepted: "0x8210e9bd2a5d8bc2c71608bf97cbb56d747cc7a054aed7897eec4b881c441c9a"
  };

  var A = {
    base: null, basePromise: null, baseError: null,
    live: [], liveTo: null, latest: null, scanning: false, scanDone: 0, scanTotal: 0, liveError: null, lastCheck: null,
    times: {}, timesPending: {},
    filter: "all", q: "", page: 1, timer: null, imgKey: null
  };

  function rerender() { if (window.__tnmRender) window.__tnmRender(); }
  function onPage() { return (location.hash.replace(/^#\/?/, "").split("/")[0] || "home") === "activity"; }

  function rpc(method, params) {
    function attempt(k) {
      return fetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params }) })
        .then(function (r) { if (!r.ok) throw new Error("RPC " + r.status); return r.json(); })
        .then(function (j) { if (j.error) throw new Error(j.error.message || "RPC error"); return j.result; })
        .catch(function (e) { if (k + 1 < RPCS.length) return attempt(k + 1); throw e; });
    }
    return attempt(0);
  }

  function addr(topic) { return topic ? ("0x" + topic.slice(-40)).toLowerCase() : null; }
  function word(data, i) { return BigInt("0x" + data.slice(2 + i * 64, 2 + (i + 1) * 64)); }
  function fmtOkb(wei) {
    var w = BigInt(wei), whole = w / 10n ** 18n, frac = (w % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "");
    return whole.toString() + (frac ? "." + frac : "");
  }

  // Compact stored log: [block, logIndex, txHash, address, topics, data]
  function decode(l) {
    var b = l[0], i = l[1], tx = l[2], a = l[3].toLowerCase(), t = l[4], d = l[5] || "0x";
    var e = { block: b, index: i, tx: tx, key: b + ":" + i };
    if (a === NFT && t[0] === TOPICS.transfer && t.length === 4) {
      e.id = Number(BigInt(t[3])); e.from = addr(t[1]); e.to = addr(t[2]);
      e.kind = e.from === ZERO ? "mint" : (e.to === DEAD ? "burn" : "transfer");
      e.group = e.kind === "transfer" ? "transfers" : "mints";
      return e;
    }
    if (a !== MK) return null;
    e.group = "market";
    var t0 = t[0];
    if (t0 === TOPICS.listed || t0 === TOPICS.updated) { e.kind = t0 === TOPICS.listed ? "listed" : "updated"; e.id = Number(BigInt(t[1])); e.from = addr(t[2]); e.price = word(d, 0); }
    else if (t0 === TOPICS.cancelled) { e.kind = "cancelled"; e.id = Number(BigInt(t[1])); e.from = addr(t[2]); }
    else if (t0 === TOPICS.sold) { e.kind = "sold"; e.id = Number(BigInt(t[1])); e.from = addr(t[2]); e.to = addr(t[3]); e.price = word(d, 0); }
    else if (t0 === TOPICS.offer) { e.kind = "offer"; e.id = Number(BigInt(t[1])); e.from = addr(t[2]); e.price = word(d, 0); }
    else if (t0 === TOPICS.offerCancelled) { e.kind = "offerCancelled"; e.id = Number(BigInt(t[1])); e.from = addr(t[2]); e.price = word(d, 0); }
    else if (t0 === TOPICS.offerAccepted) { e.kind = "offerAccepted"; e.id = Number(BigInt(t[1])); e.from = addr(t[2]); e.to = addr(t[3]); e.price = word(d, 0); }
    else return null;
    return e;
  }

  function loadBase() {
    if (A.basePromise) return A.basePromise;
    A.basePromise = fetch("data/tapecode-activity.json").then(function (r) { if (!r.ok) throw new Error("activity file " + r.status); return r.json(); })
      .then(function (j) {
        A.base = j; A.liveTo = j.scannedTo;
        Object.keys(j.times || {}).forEach(function (k) { A.times[k] = j.times[k]; });
        rerender();
        scanLive();
        if (!A.timer) A.timer = setInterval(function () { if (onPage() && !A.scanning) scanLive(); }, REFRESH_MS);
        return j;
      })
      .catch(function (e) { A.baseError = String(e.message || e); rerender(); return null; });
    return A.basePromise;
  }

  function scanLive() {
    if (!A.base || A.scanning) return Promise.resolve();
    A.scanning = true;
    return rpc("eth_blockNumber", []).then(function (bn) {
      var latest = parseInt(bn, 16);
      A.latest = latest;
      var from = A.liveTo + 1;
      if (from > latest) { A.scanning = false; A.liveError = null; A.lastCheck = Date.now(); rerender(); return; }
      var ranges = [];
      for (var s = from; s <= latest; s += 100) ranges.push([s, Math.min(s + 99, latest)]);
      A.scanDone = 0; A.scanTotal = ranges.length; rerender();
      var got = [], failed = null, next = 0;
      function worker() {
        if (failed || next >= ranges.length) return Promise.resolve();
        var rg = ranges[next++];
        return rpc("eth_getLogs", [{ address: [NFT, MK], fromBlock: "0x" + rg[0].toString(16), toBlock: "0x" + rg[1].toString(16) }])
          .then(function (logs) {
            logs.forEach(function (lg) { got.push([parseInt(lg.blockNumber, 16), parseInt(lg.logIndex, 16), lg.transactionHash, lg.address.toLowerCase(), lg.topics, lg.data]); });
            A.scanDone++;
            if (A.scanDone % 5 === 0) rerender();
            return worker();
          })
          .catch(function (e) { failed = e; });
      }
      var ws = [];
      for (var w = 0; w < 4; w++) ws.push(worker());
      return Promise.all(ws).then(function () {
        A.scanning = false;
        if (failed) { A.liveError = String(failed.message || failed); rerender(); return; }
        var seen = {};
        A.live.forEach(function (l) { seen[l[0] + ":" + l[1]] = 1; });
        got.forEach(function (l) { if (!seen[l[0] + ":" + l[1]]) { seen[l[0] + ":" + l[1]] = 1; A.live.push(l); } });
        A.liveTo = latest; A.liveError = null; A.lastCheck = Date.now();
        rerender();
      });
    }).catch(function (e) { A.scanning = false; A.liveError = String(e.message || e); rerender(); });
  }

  function loadTimes(blocks) {
    var need = blocks.filter(function (b) { return A.times[b] == null && !A.timesPending[b]; });
    if (!need.length) return;
    need.forEach(function (b) { A.timesPending[b] = 1; });
    var chunks = [];
    for (var i = 0; i < need.length; i += 10) chunks.push(need.slice(i, i + 10));
    chunks.reduce(function (p, ch) {
      return p.then(function () {
        var body = ch.map(function (b, k) { return { jsonrpc: "2.0", id: k, method: "eth_getBlockByNumber", params: ["0x" + b.toString(16), false] }; });
        return fetch(RPCS[0], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
          .then(function (r) { return r.json(); })
          .then(function (j) { (Array.isArray(j) ? j : [j]).forEach(function (x) { if (x && x.result) A.times[ch[x.id]] = parseInt(x.result.timestamp, 16); }); });
      }).catch(function () {});
    }, Promise.resolve()).then(function () { rerender(); });
  }

  function fmtTime(ts) {
    if (ts == null) return "…";
    return new Date(ts * 1000).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function ago(ts) {
    if (ts == null) return "";
    var s = Math.max(0, Math.round(Date.now() / 1000 - ts));
    if (s < 60) return s + "s ago";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    return Math.floor(s / 86400) + "d ago";
  }
  function acct(a, me) {
    if (!a) return "—";
    if (a === ZERO) return "—";
    var label = me && a === me.toLowerCase() ? "You" : short(a);
    return '<a class="mono" href="https://www.oklink.com/x-layer/address/' + a + '" target="_blank" rel="noopener">' + esc(label) + "</a>";
  }

  var LABELS = { mint: "Mint", transfer: "Transfer", burn: "Burn", listed: "Listed on this site", updated: "Price updated on this site", cancelled: "Listing cancelled on this site", sold: "Sale on this site", offer: "Offer on this site", offerCancelled: "Offer cancelled on this site", offerAccepted: "Offer accepted on this site" };

  function allEvents() {
    var out = [];
    (A.base ? A.base.logs : []).forEach(function (l) { var e = decode(l); if (e) out.push(e); });
    A.live.forEach(function (l) { var e = decode(l); if (e) out.push(e); });
    out.sort(function (x, y) { return y.block - x.block || y.index - x.index; });
    return out;
  }

  function activityView(me) {
    loadBase();
    var head = '<div class="sec-head" style="margin-top:4px"><div><h1 style="margin:0" data-testid="act-title">Recent activity · TapeCode-Test1 <span class="pill pill-real">X Layer</span></h1>' +
      '<p class="muted small" style="margin:4px 0 0">Real on-chain events: TapeCode-Test1 mints, transfers and burns, plus listings, sales and offers on our marketplace contract. Nothing here is demo data.</p></div></div>';
    if (!A.base) return head + '<p class="empty">' + (A.baseError ? "The activity history file could not be loaded (" + esc(A.baseError) + ")." : "Loading activity history…") + '</p>';

    var status;
    if (A.scanning) status = '<b>Reading new X Layer blocks…</b> ' + A.scanDone + ' of ' + A.scanTotal + ' requests done.';
    else if (A.liveError) status = '<b>Live update failed:</b> ' + esc(A.liveError) + '. Showing events up to block ' + A.liveTo.toLocaleString("en-US") + '. <button class="btn btn-sm" data-action="act-refresh">Try again</button>';
    else status = '<b class="up" data-testid="act-live">● Live</b> Read up to X Layer block <b data-testid="act-block">' + (A.liveTo || 0).toLocaleString("en-US") + '</b>' + (A.lastCheck ? ', checked ' + esc(new Date(A.lastCheck).toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka" })) + ' (Dhaka time)' : "") + '. Checks again every 30 seconds while this page is open. <button class="btn btn-sm" data-action="act-refresh">Refresh</button>';
    var note = '<div class="tc-status" data-testid="act-source">' + status +
      '<div class="small muted" style="margin-top:6px">Source: event logs of the TapeCode-Test1 NFT contract (<span class="mono">' + esc(T.NFT) + '</span>) and our marketplace contract (<span class="mono">' + esc(T.MARKETPLACE) + '</span>) on X Layer. ' +
      '<b>Recent activity only.</b> Saved history starts at block ' + A.base.fromBlock.toLocaleString("en-US") + ' (' + esc(A.base.fromTimeText || "") + '), about 7 days before it was saved, and runs to block ' + A.base.scannedTo.toLocaleString("en-US") + ', read from X Layer on ' + esc(A.base.scannedAtText) + '. Older events are not shown, because the public X Layer RPCs only return 100 blocks of logs per request. Newer blocks are read live in your browser. ' +
      'OKX sales and listings activity is not included: OKX does not let other websites read its data directly (CORS). A plain transfer can be a gift, a move between wallets or a sale on another marketplace; the chain does not record a price for it, so no price is shown for transfers.</div></div>';

    var evs = allEvents();
    var counts = { all: evs.length, transfers: 0, mints: 0, market: 0 };
    evs.forEach(function (e) { counts[e.group]++; });
    var q = A.q.trim().replace(/^#/, "");
    var list = evs.filter(function (e) { return (A.filter === "all" || e.group === A.filter) && (!q || String(e.id).indexOf(q) === 0); });
    var pages = Math.max(1, Math.ceil(list.length / PAGE));
    if (A.page > pages) A.page = pages;
    var vis = list.slice((A.page - 1) * PAGE, A.page * PAGE);

    var ids = [];
    vis.forEach(function (e) { if (ids.indexOf(e.id) < 0) ids.push(e.id); });
    var key = ids.join(",");
    if (ids.length && A.imgKey !== key) { A.imgKey = key; T.loadMeta(ids).then(function () { rerender(); }); }
    loadTimes(vis.map(function (e) { return e.block; }).filter(function (b, i, arr) { return arr.indexOf(b) === i && A.times[b] == null; }));

    function chip(k, label) { return '<button class="tier-chip act-chip' + (A.filter === k ? " active" : "") + '" data-action="act-filter" data-filter="' + k + '" data-testid="act-filter">' + label + ' <span class="cnt">' + counts[k].toLocaleString("en-US") + "</span></button>"; }
    var bar = '<div class="tier-bar act-bar">' + chip("all", "All") + chip("transfers", "Transfers") + chip("mints", "Mints &amp; burns") + chip("market", "Our marketplace") +
      '<input type="search" id="actQ" placeholder="Token #" value="' + esc(A.q) + '" aria-label="Filter activity by token number" data-testid="act-search" /></div>';

    var rows = vis.map(function (e) {
      var ts = A.times[e.block];
      var fromTo;
      if (e.kind === "mint") fromTo = "Minted to " + acct(e.to, me);
      else if (e.kind === "burn") fromTo = acct(e.from, me) + " → burned";
      else if (e.kind === "listed" || e.kind === "updated" || e.kind === "cancelled") fromTo = "Seller " + acct(e.from, me);
      else if (e.kind === "offer" || e.kind === "offerCancelled") fromTo = "Bidder " + acct(e.from, me);
      else if (e.kind === "offerAccepted") fromTo = "Seller " + acct(e.from, me) + " → bidder " + acct(e.to, me);
      else fromTo = acct(e.from, me) + " → " + acct(e.to, me);
      var price = e.price != null ? esc(fmtOkb(e.price)) + " OKB" : '<span class="muted">—</span>';
      return '<tr data-testid="act-row" data-kind="' + e.kind + '" data-id="' + e.id + '" data-block="' + e.block + '">' +
        '<td><span class="pill act-kind act-' + e.kind + '" data-testid="act-kind">' + esc(LABELS[e.kind]) + "</span></td>" +
        '<td><a class="col-cell okx-item-cell" href="#/tapecode/' + e.id + '"><span class="okx-thumb" data-testid="act-thumb">' + T.imgHtml(e.id, "okx-thumb-img") + '</span><span class="nm">#' + e.id + "</span></a></td>" +
        '<td class="small">' + fromTo + "</td>" +
        '<td>' + price + "</td>" +
        '<td class="small" title="Block ' + e.block + '">' + esc(fmtTime(ts)) + (ts != null ? '<div class="muted">' + esc(ago(ts)) + "</div>" : "") + "</td>" +
        '<td><a class="small mono" href="https://www.oklink.com/x-layer/tx/' + esc(e.tx) + '" target="_blank" rel="noopener" data-testid="act-tx">' + esc(e.tx.slice(0, 10)) + "… ↗</a></td></tr>";
    }).join("");

    var empty = A.filter === "market" && !counts.market
      ? '<p class="empty" data-testid="act-empty">No listings, sales or offers have been made on our marketplace contract in this recent window (checked from its deployment block ' + MK_DEPLOY_BLOCK.toLocaleString("en-US") + ").</p>"
      : '<p class="empty" data-testid="act-empty">No activity matches.</p>';

    return head + note + bar +
      (vis.length ? '<div class="table-wrap rank-wrap"><table class="table act-table"><thead><tr><th>Event</th><th>Item</th><th>From / to</th><th>Price</th><th>Time (Dhaka)</th><th>Transaction</th></tr></thead><tbody>' + rows + "</tbody></table></div>" : empty) +
      (list.length > PAGE ? '<div class="tc-pager"><button class="btn" data-action="act-page" data-dir="-1"' + (A.page <= 1 ? " disabled" : "") + '>← Newer</button><span class="small muted">Page ' + A.page + " of " + pages + '</span><button class="btn" data-action="act-page" data-dir="1"' + (A.page >= pages ? " disabled" : "") + ">Older →</button></div>" : "");
  }

  function handleAction(act) {
    if (act === "act-filter") { var el = arguments[1]; A.filter = el.dataset.filter; A.page = 1; rerender(); return true; }
    if (act === "act-page") { var el2 = arguments[1]; A.page = Math.max(1, A.page + Number(el2.dataset.dir)); rerender(); window.scrollTo(0, 0); return true; }
    if (act === "act-refresh") { scanLive(); return true; }
    return false;
  }
  function handleInput(e) {
    if (e.target.id !== "actQ") return false;
    A.q = e.target.value; A.page = 1; var pos = e.target.selectionStart; rerender();
    var q = document.getElementById("actQ"); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (x) {} }
    return true;
  }

  window.TACT = { activityView: activityView, handleAction: handleAction, handleInput: handleInput, _state: A };
})();
