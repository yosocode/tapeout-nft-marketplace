(function () {
  "use strict";
  // On-site buying of OKX TapeCode-Test1 listings.
  // The backend prepares the OKX buy transaction and checks it. This file checks it again in the browser,
  // shows the verified price, and only then asks the buyer's own wallet to confirm. Nothing is signed automatically.
  var T = window.TCT;
  var esc = T.esc, short = T.short;
  var API = String(window.OKX_BUY_API || "").replace(/\/+$/, "");
  var NFT = "0x0e91460d6823c711643e650a9a4c0cc21de41614";
  var OKX_MARKET = "0xa7fd99748ce527eadc0bdac60cba8a4ef4090f7c";
  var SELECTOR = "0x99818378";
  var TAIL_MARKER = "000000b400010100";
  var TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  var CHAIN_HEX = "0xc4";
  var enabled = false;

  function rerender() { if (window.__tnmRender) window.__tnmRender(); }
  function okxUrl(id) { return T.okxUrl(id); }
  function fmtOkb(wei) { var b = BigInt(wei), w = b / 10n ** 18n, f = (b % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, ""); return w.toString() + (f ? "." + f : ""); }
  function hexQty(v) { return "0x" + BigInt(v).toString(16); }

  // ---------- enable only when a backend is configured and answers ----------
  function probe() {
    if (!API) return;
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 8000);
    fetch(API + "/api/health", { signal: ctl ? ctl.signal : undefined }).then(function (r) { return r.json(); }).then(function (j) {
      clearTimeout(timer);
      if (j && j.ok && j.service === "okx-buy-backend") { enabled = true; rerender(); }
    }).catch(function () { clearTimeout(timer); });
  }

  function buttonHtml(id, mine, cls, testid, label) {
    if (mine) return '<a class="' + cls + '" href="' + okxUrl(id) + '" target="_blank" rel="noopener" data-testid="' + testid + '">View on OKX ↗</a>';
    if (!enabled) return '<a class="' + cls + '" href="' + okxUrl(id) + '" target="_blank" rel="noopener" data-testid="' + testid + '">' + (label || "Buy on OKX ↗") + '</a>';
    return '<button type="button" class="' + cls + '" data-okxbuy="' + id + '" data-testid="okx-onsite-buy">Buy</button> ' +
      '<a class="small" href="' + okxUrl(id) + '" target="_blank" rel="noopener" data-testid="' + testid + '">OKX ↗</a>';
  }

  // ---------- modal ----------
  var M = null; // current purchase state
  function backdrop() { return document.getElementById("modalBackdrop"); }
  function openModal(html) { document.getElementById("modal").innerHTML = html; backdrop().hidden = false; }
  function closeModal() { backdrop().hidden = true; M = null; }
  function fallback(id) { return '<a class="btn" href="' + okxUrl(id) + '" target="_blank" rel="noopener" data-testid="okxbuy-fallback">Buy on OKX ↗</a>'; }

  function draw() {
    if (!M) return;
    var id = M.id;
    var h = '<h2 id="modalTitle">Buy TapeCode-Test1 #' + id + ' <span class="pill pill-okx">OKX listing</span></h2>';
    if (M.stage === "connect") {
      h += '<p>Connect your wallet to buy this OKX listing here. You confirm the purchase in your own wallet.</p>' +
        '<div class="hero-actions"><button class="btn btn-primary" data-action="connect" data-testid="okxbuy-connect">Connect wallet</button>' + fallback(id) +
        '<button class="btn btn-ghost" data-okxbuy-act="close">Close</button></div>';
    } else if (M.stage === "loading") {
      h += '<p class="muted" data-testid="okxbuy-status">Reading the live OKX listing and checking the purchase transaction…</p>' +
        '<div class="hero-actions">' + fallback(id) + '<button class="btn btn-ghost" data-okxbuy-act="close">Close</button></div>';
    } else if (M.stage === "error") {
      h += '<p class="down" data-testid="okxbuy-error">' + esc(M.error) + '</p><p class="small muted">You can still buy this listing on OKX.</p>' +
        '<div class="hero-actions">' + (M.retry ? '<button class="btn" data-okxbuy-act="retry">Try again</button>' : '') + fallback(id) +
        '<button class="btn btn-ghost" data-okxbuy-act="close">Close</button></div>';
    } else if (M.stage === "ready" || M.stage === "sending") {
      var p = M.prep, o = p.order;
      h += '<div class="okxbuy-price"><small class="muted">Live OKX price (includes the OKX 1% fee)</small><div class="price" data-testid="okxbuy-price">' + esc(fmtOkb(o.priceWei)) + ' OKB</div></div>' +
        '<p class="small">Seller <span class="mono">' + esc(short(o.seller)) + '</span> · Buyer <span class="mono">' + esc(short(M.buyer)) + '</span> · Your OKB balance: <b>' + (M.balance == null ? "…" : esc(fmtOkb(M.balance))) + ' OKB</b></p>' +
        '<ul class="okxbuy-checks small" data-testid="okxbuy-checks">' + M.checks.map(function (c) { return '<li class="' + (c.ok ? "up" : "down") + '">' + (c.ok ? "✓ " : "✗ ") + esc(c.check) + '</li>'; }).join("") + '</ul>';
      if (M.lowFunds) h += '<p class="down small" data-testid="okxbuy-lowfunds">Your wallet has less OKB than this price plus gas. Add OKB on X Layer before buying.</p>';
      if (M.note) h += '<p class="small ' + (M.noteErr ? "down" : "muted") + '" data-testid="okxbuy-note">' + M.note + '</p>';
      h += '<p class="small muted">The OKX price can change. If it changes, the purchase is checked again before your wallet is asked.</p>' +
        '<div class="hero-actions"><button class="btn btn-primary" data-okxbuy-act="confirm" data-testid="okxbuy-confirm"' + (M.stage === "sending" || M.lowFunds ? " disabled" : "") + '>' +
        (M.stage === "sending" ? "Confirm in your wallet…" : "Confirm purchase of " + esc(fmtOkb(o.priceWei)) + " OKB") + '</button>' + fallback(id) +
        '<button class="btn btn-ghost" data-okxbuy-act="close">Close</button></div>';
    } else if (M.stage === "sent") {
      h += '<p data-testid="okxbuy-sent">' + M.note + '</p><div class="hero-actions">' + (M.failed ? fallback(id) : '') + '<button class="btn btn-ghost" data-okxbuy-act="close">Close</button></div>';
    }
    openModal(h);
  }

  // ---------- browser-side verification of the prepared transaction ----------
  function decode(data) {
    if (typeof data !== "string" || !/^0x[0-9a-fA-F]*$/.test(data) || data.length !== 10 + 2048 * 2) return null;
    var b = data.slice(10).toLowerCase();
    function at(s, e) { return b.slice(s * 2, e * 2); }
    return {
      buyer1: "0x" + at(335, 355), orderHash: "0x" + at(191, 223), buyer: "0x" + at(1860, 1880),
      seller: "0x" + at(1880, 1900), nft: "0x" + at(1900, 1920),
      tokenId: Number(BigInt("0x" + at(1920, 1952))), amount: Number(BigInt("0x" + at(1952, 1984))),
      priceWei: BigInt("0x" + at(1984, 2016)).toString(), tailMarker: at(1852, 1860)
    };
  }
  function traceLogs(node, acc) { (node.logs || []).forEach(function (l) { acc.push(l); }); (node.calls || []).forEach(function (c) { traceLogs(c, acc); }); return acc; }

  function verify(id, buyer, p) {
    var checks = [];
    function chk(name, ok) { checks.push({ check: name, ok: !!ok }); }
    var tx = p && p.tx, o = p && p.order;
    chk("backend checked the transaction", p && p.ok && p.verified === true);
    if (!tx || !o) { chk("backend returned a transaction", false); return Promise.resolve(checks); }
    buyer = buyer.toLowerCase();
    chk("listing is TapeCode-Test1 #" + id, Number(o.tokenId) === Number(id));
    chk("transaction is on X Layer", Number(tx.chainId) === 196);
    chk("transaction goes to the OKX marketplace contract", String(tx.to).toLowerCase() === OKX_MARKET);
    chk("transaction is sent from your wallet", String(tx.from).toLowerCase() === buyer);
    chk("transaction uses the OKX buy function", String(tx.data).slice(0, 10).toLowerCase() === SELECTOR);
    var valueOk = false;
    try { valueOk = BigInt(tx.value) === BigInt(o.priceWei) && BigInt(tx.value) > 0n; } catch (e) {}
    chk("you pay exactly the OKX listing price in OKB", valueOk);
    var t = decode(String(tx.data));
    chk("calldata has the expected OKX layout", t && t.tailMarker === TAIL_MARKER);
    if (t) {
      chk("the NFT goes to your wallet", t.buyer === buyer && t.buyer1 === buyer);
      chk("seller matches the OKX listing", t.seller === String(o.seller).toLowerCase());
      chk("NFT is TapeCode-Test1 #" + id, t.nft === NFT && t.tokenId === Number(id) && t.amount === 1);
      chk("price in the transaction equals the OKX listing price", t.priceWei === String(o.priceWei));
      chk("transaction matches the OKX order", !!o.orderHash && t.orderHash === String(o.orderHash).toLowerCase());
    }
    if (!checks.every(function (c) { return c.ok; })) return Promise.resolve(checks);
    // Independent read-only simulation from the browser (drpc supports debug_traceCall with a balance override).
    var call = { from: buyer, to: tx.to, data: tx.data, value: hexQty(tx.value) };
    var ov = {}; ov[buyer] = { balance: hexQty(BigInt(tx.value) + 10n ** 18n) };
    return fetch("https://xlayer.drpc.org", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "debug_traceCall", params: [call, "latest", { tracer: "callTracer", tracerConfig: { withLog: true }, stateOverrides: ov }] }) })
      .then(function (r) { return r.json(); }).then(function (j) {
        var tr = j && j.result;
        if (!tr) { chk("simulation proves the NFT goes to your wallet", false); return checks; }
        chk("simulation does not revert", !tr.error);
        var transfers = traceLogs(tr, []).filter(function (l) { return String(l.address).toLowerCase() === NFT && (l.topics || []).length === 4 && String(l.topics[0]).toLowerCase() === TRANSFER; });
        var m = transfers.filter(function (l) { return Number(BigInt(l.topics[3])) === Number(id); });
        chk("simulation sends this NFT from the seller to your wallet", m.length === 1 && transfers.length === 1 &&
          ("0x" + m[0].topics[1].slice(-40)).toLowerCase() === String(o.seller).toLowerCase() && ("0x" + m[0].topics[2].slice(-40)).toLowerCase() === buyer);
        return checks;
      }).catch(function () { chk("simulation proves the NFT goes to your wallet", false); return checks; });
  }

  function api(path, body) {
    return fetch(API + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined)
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }, function () { return { status: r.status, body: null }; }); });
  }

  function accounts() {
    if (!window.ethereum || !window.ethereum.request) return Promise.resolve([]);
    return window.ethereum.request({ method: "eth_accounts" }).catch(function () { return []; });
  }

  function prepareFor(expectedPrice) {
    var st = M;
    st.stage = "loading"; st.note = null; draw();
    return accounts().then(function (accts) {
      if (M !== st) return;
      if (!accts || !accts.length) { st.stage = "connect"; draw(); return; }
      st.buyer = accts[0].toLowerCase();
      return api("/api/okx/prepare", { tokenId: st.id, buyer: st.buyer, orderId: st.orderId || undefined }).then(function (res) {
        if (M !== st) return;
        var p = res.body;
        if (!p || !p.ok) { st.stage = "error"; st.error = (p && p.error) || "The OKX buy service did not answer."; st.retry = true; draw(); return; }
        st.orderId = p.order.orderId;
        return verify(st.id, st.buyer, p).then(function (checks) {
          if (M !== st) return;
          st.prep = p; st.checks = checks;
          if (!checks.every(function (c) { return c.ok; })) {
            st.stage = "error"; st.error = "The purchase transaction did not pass the safety checks, so your wallet was not asked to sign."; st.retry = true; draw(); return;
          }
          if (expectedPrice != null && BigInt(expectedPrice) !== BigInt(p.order.priceWei)) {
            st.note = "The OKX price changed to <b>" + esc(fmtOkb(p.order.priceWei)) + " OKB</b>. Check the new price before confirming."; st.noteErr = true;
          }
          return T.rpcRaw("eth_getBalance", [st.buyer, "latest"]).then(function (j) { st.balance = j && j.result ? BigInt(j.result) : null; }).catch(function () { st.balance = null; }).then(function () {
            if (M !== st) return;
            st.lowFunds = st.balance != null && st.balance < BigInt(p.order.priceWei);
            st.stage = "ready"; draw();
          });
        });
      });
    }).catch(function (e) {
      if (M !== st) return;
      st.stage = "error"; st.error = "Could not prepare the purchase: " + ((e && e.message) || "network error") + "."; st.retry = true; draw();
    });
  }

  function confirm() {
    var st = M;
    if (!st || st.stage !== "ready") return;
    var shownPrice = st.prep.order.priceWei;
    st.stage = "sending"; draw();
    // Re-read the live order right before signing; if the price or order changed, show it again instead of signing.
    api("/api/okx/quote?tokenId=" + st.id).then(function (res) {
      if (M !== st) return;
      var q = res.body;
      var same = q && q.ok && (q.orders || []).some(function (o) { return o.orderId === st.orderId && String(o.priceWei) === String(shownPrice); });
      if (!same) { st.orderId = null; st.note = null; return prepareFor(null).then(function () { if (M === st && st.stage === "ready") { st.note = "The OKX listing changed. Check the price again before confirming."; st.noteErr = true; draw(); } }); }
      return prepareFor2(st, shownPrice);
    }).catch(function () {
      if (M !== st) return;
      st.stage = "error"; st.error = "Could not re-check the OKX listing. Nothing was sent."; st.retry = true; draw();
    });
  }

  // Fresh prepare + verify immediately before the wallet prompt.
  function prepareFor2(st, shownPrice) {
    return api("/api/okx/prepare", { tokenId: st.id, buyer: st.buyer, orderId: st.orderId }).then(function (res) {
      if (M !== st) return;
      var p = res.body;
      if (!p || !p.ok) { st.stage = "error"; st.error = (p && p.error) || "The OKX buy service did not answer. Nothing was sent."; st.retry = true; draw(); return; }
      return verify(st.id, st.buyer, p).then(function (checks) {
        if (M !== st) return;
        st.prep = p; st.checks = checks;
        if (!checks.every(function (c) { return c.ok; })) { st.stage = "error"; st.error = "The purchase transaction did not pass the safety checks. Your wallet was not asked to sign."; st.retry = true; draw(); return; }
        if (BigInt(p.order.priceWei) !== BigInt(shownPrice)) { st.stage = "ready"; st.note = "The OKX price changed to <b>" + esc(fmtOkb(p.order.priceWei)) + " OKB</b>. Check the new price before confirming."; st.noteErr = true; draw(); return; }
        return T.ensureXLayer().then(function () {
          return window.ethereum.request({ method: "eth_chainId" });
        }).then(function (cid) {
          if (parseInt(cid, 16) !== 196) throw new Error("Switch your wallet to X Layer first.");
          if (M !== st) return null;
          return window.ethereum.request({ method: "eth_sendTransaction", params: [{ from: st.buyer, to: p.tx.to, data: p.tx.data, value: hexQty(p.tx.value), chainId: CHAIN_HEX }] });
        }).then(function (h) {
          if (!h || M !== st) return;
          st.stage = "sent"; st.note = "Purchase sent. Waiting for confirmation… " + T_txLink(h); draw();
          return T.waitReceipt(h).then(function (rc) {
            if (M !== st) return;
            var got = (rc.logs || []).some(function (l) { return String(l.address).toLowerCase() === NFT && (l.topics || []).length === 4 && String(l.topics[0]).toLowerCase() === TRANSFER &&
              Number(BigInt(l.topics[3])) === st.id && ("0x" + l.topics[2].slice(-40)).toLowerCase() === st.buyer; });
            if (rc.status === "0x1" && got) { st.note = "Purchase confirmed. TapeCode-Test1 #" + st.id + " is now in your wallet. " + T_txLink(h); st.failed = false; }
            else { st.note = "The purchase did not complete on-chain. " + T_txLink(h); st.failed = true; }
            draw(); rerender();
          });
        }).catch(function (e) {
          if (M !== st) return;
          st.stage = "ready";
          st.note = esc(e && e.code === 4001 ? "You rejected the purchase in your wallet. Nothing was sent." : ((e && e.message) || "The wallet did not send the purchase."));
          st.noteErr = true; draw();
        });
      });
    });
  }
  function T_txLink(h) { return '<a href="https://www.oklink.com/x-layer/tx/' + esc(h) + '" target="_blank" rel="noopener">View transaction ↗</a>'; }

  function start(id) {
    M = { id: Number(id), stage: "loading", orderId: null };
    draw();
    prepareFor(null);
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-okxbuy]");
    if (b) { e.preventDefault(); start(b.getAttribute("data-okxbuy")); return; }
    var a = e.target.closest("[data-okxbuy-act]");
    if (!a || !M) return;
    var act = a.getAttribute("data-okxbuy-act");
    if (act === "close") closeModal();
    else if (act === "retry") { M.orderId = null; prepareFor(null); }
    else if (act === "confirm") confirm();
  });
  // If the wallet connects while the modal asks for it, continue.
  if (window.ethereum && window.ethereum.on) window.ethereum.on("accountsChanged", function () { if (M && M.stage === "connect") prepareFor(null); });

  window.OKXBUY = { buttonHtml: buttonHtml, enabled: function () { return enabled; }, _verify: verify, _state: function () { return M; } };
  probe();
})();
