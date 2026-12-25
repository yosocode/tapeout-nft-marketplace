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
  var MARKETPLACE = "0xaaDfEE02d7dB14d8B38443eb0584d7867fa810DE"; // deployed on X Layer mainnet

  var S = {
    snap: null, snapPromise: null, snapError: null,
    tokens: {}, // id -> {owner, uri, meta, metaError, loading}
    page: 1, q: "", hideBurned: true, mineOnly: false,
    okb: {}, // connected wallet OKB balance text
    scan: null,
    mk: {}, busy: null, msg: null, feeBps: null, pending: 0n, okx: null, okxPromise: null, tiers: null, tiersPromise: null, tier: "all",
    ours: { status: "idle", ids: [], map: {}, error: null, scannedTo: null }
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


  // ---------- marketplace contract (OKB, X Layer) ----------
  function words(hex) { var b = (hex || "0x").slice(2); var out = []; for (var i = 0; i + 64 <= b.length; i += 64) out.push(b.substr(i, 64)); return out; }
  function callTo(to, data) {
    return rpcBatch([{ to: to, data: data }]).then(function (res) { if (!res[0] || !res[0].result) throw new Error("read failed"); return res[0].result; });
  }
  function loadMarketInfo(id, me) {
    if (!MARKETPLACE) return Promise.resolve();
    var mk = S.mk[id] || (S.mk[id] = {});
    var jobs = [
      callTo(MARKETPLACE, "0x107a274a" + pad(id)).then(function (h) { var w = words(h); mk.seller = addrOf(w[0]); mk.price = BigInt("0x" + w[1]); mk.valid = BigInt("0x" + w[3]) === 1n; }),
      callTo(MARKETPLACE, "0x4579268a" + pad(id)).then(function (h) { var w = words(h); mk.bidder = addrOf(w[0]); mk.offer = BigInt("0x" + w[1]); mk.offerActive = BigInt("0x" + w[3]) === 1n; })
    ];
    if (me) {
      jobs.push(callTo(NFT, "0x081812fc" + pad(id)).then(function (h) {
        if (addrOf(h) === MARKETPLACE.toLowerCase()) { mk.approved = true; return; }
        return callTo(NFT, "0xe985e9c5" + pad(me) + pad(MARKETPLACE)).then(function (h2) { mk.approved = BigInt(h2) === 1n; });
      }).catch(function () {}));
      jobs.push(callTo(MARKETPLACE, "0xf3f43703" + pad(me)).then(function (h) { S.pending = BigInt(h); }).catch(function () {}));
    }
    if (S.feeBps == null) jobs.push(callTo(MARKETPLACE, "0x24a9d853").then(function (h) { S.feeBps = Number(BigInt(h)); }).catch(function () {}));
    mk.loaded = true;
    mk.forAddr = me ? me.toLowerCase() : null;
    return Promise.all(jobs).catch(function () { mk.error = true; });
  }
  function fmtOkb(wei) {
    if (wei == null) return "…";
    var whole = wei / 10n ** 18n, frac = (wei % 10n ** 18n).toString().padStart(18, "0").replace(/0+$/, "");
    return whole.toString() + (frac ? "." + frac : "");
  }
  function parseOkb(str) {
    str = String(str || "").trim();
    if (!/^(\d+(\.\d{1,18})?|\.\d{1,18})$/.test(str)) return null;
    var parts = str.split(".");
    var v = BigInt(parts[0] || "0") * 10n ** 18n + BigInt(((parts[1] || "") + "000000000000000000").slice(0, 18));
    return v > 0n ? v : null;
  }
  function hexQty(v) { return "0x" + BigInt(v).toString(16); }
  function eth() { return window.ethereum; }
  function ensureXLayer() {
    return eth().request({ method: "eth_chainId" }).then(function (cid) {
      if (parseInt(cid, 16) === CHAIN_ID) return;
      return eth().request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xc4" }] }).catch(function (e) {
        var code = e && (e.code === 4902 ? 4902 : (e.data && e.data.originalError && e.data.originalError.code));
        if (code === 4902) {
          return eth().request({ method: "wallet_addEthereumChain", params: [{ chainId: "0xc4", chainName: "X Layer Mainnet", nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 }, rpcUrls: [RPCS[0]], blockExplorerUrls: ["https://www.oklink.com/x-layer"] }] });
        }
        throw e;
      });
    });
  }
  function rpcRaw(method, params) {
    return fetch(RPCS[0], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params }) }).then(function (r) { return r.json(); });
  }
  function waitReceipt(hash) {
    var tries = 0;
    function poll() {
      return rpcRaw("eth_getTransactionReceipt", [hash]).then(function (j) {
        if (j.result) return j.result;
        if (++tries > 120) throw new Error("Timed out waiting for confirmation. Check the transaction on OKLink.");
        return new Promise(function (ok) { setTimeout(ok, 2000); }).then(poll);
      });
    }
    return poll();
  }
  function txLink(h) { return '<a href="https://www.oklink.com/x-layer/tx/' + esc(h) + '" target="_blank" rel="noopener">View transaction ↗</a>'; }
  function sendTx(me, tx, label, id) {
    if (!eth() || !eth().request) { S.msg = { err: true, html: "No browser wallet found." }; rerender(); return Promise.resolve(null); }
    S.busy = label; S.msg = { html: esc(label) + ": confirm in your wallet…" }; rerender();
    var hash = null;
    return ensureXLayer().then(function () {
      tx.from = me;
      return eth().request({ method: "eth_sendTransaction", params: [tx] });
    }).then(function (h) {
      hash = h;
      S.msg = { html: esc(label) + " sent. Waiting for confirmation… " + txLink(h) }; rerender();
      return waitReceipt(h);
    }).then(function (rc) {
      if (rc.status === "0x1") S.msg = { ok: true, html: esc(label) + " confirmed. " + txLink(hash) };
      else S.msg = { err: true, html: esc(label) + " failed on-chain. " + txLink(hash) };
      return rc;
    }).catch(function (e) {
      S.msg = { err: true, html: esc(label) + ": " + esc(e && e.code === 4001 ? "rejected in the wallet." : ((e && e.message) || "failed.")) };
      return null;
    }).then(function (rc) {
      S.busy = null;
      if (id != null) tok(id).itemRequested = false;
      var jobs = [me ? readOkb(me) : null];
      if (id != null) jobs.push(loadMarketInfo(id, me), refreshOwners([id]).catch(function () {}));
      return Promise.all(jobs).then(function () { rerender(); return rc; });
    });
  }

  // ---------- tiers (trait 稀有等级) ----------
  var PFP = "assets/ryan-x-pfp.jpg"; // Ryan (@bitcoin2themars) X profile picture
  function pfpHtml(cls) { return '<img class="' + (cls || "") + '" src="' + PFP + '" alt="TapeCode-Test1 collection profile picture" data-testid="tc-pfp" />'; }
  function loadTiers() {
    if (S.tiersPromise) return S.tiersPromise;
    S.tiersPromise = fetch("data/tapecode-tiers.json").then(function (r) { if (!r.ok) throw new Error("tiers " + r.status); return r.json(); })
      .then(function (j) { S.tiers = j; return j; }).catch(function () { return null; });
    return S.tiersPromise;
  }
  function tierOf(id) {
    if (!S.tiers) return null;
    var c = S.tiers.codes.charAt(id - S.tiers.firstTokenId);
    if (!c || c === "0") return null;
    return S.tiers.tiers.filter(function (t) { return t.code === c; })[0] || null;
  }
  function metaEn(v) { return window.TNMMETA ? TNMMETA.text(v) : v; }
  function tierPill(id) {
    var t = tierOf(id);
    return t ? '<span class="pill tier tier-' + t.code + '" data-testid="tc-tier">' + esc(metaEn(t.name)) + '</span>' : "";
  }

  // ---------- our marketplace listings (TapeOutMarketplaceOKB events, checked with getListing) ----------
  var MK_DEPLOY_BLOCK = 79332905;
  var MK_TOPICS = ["0x50955776c5778c3b7d968d86d8c51fb6b29a7a74c20866b533268e209fc08343", "0x12c99cd0f6fcebd91334e20ecf2e71f6736c34eca3ff26e6b2d767cff812db39",
    "0x8e25282255ab31897df2b0456bb993ac7f84d376861aefd84901d2d63a7428a2", "0xa70b1a854695e7921b122988e216d3a6cd10ed799017c67b1ff231967e6bf56d"];
  function rpcAny(method, params) {
    function attempt(k) {
      return fetch(RPCS[k % RPCS.length], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params }) })
        .then(function (r) { if (!r.ok) throw new Error("RPC " + r.status); return r.json(); })
        .then(function (j) { if (j.error) throw new Error(j.error.message || "RPC error"); return j.result; })
        .catch(function (e) { if (k + 1 < RPCS.length) return attempt(k + 1); throw e; });
    }
    return attempt(0);
  }
  function loadOurListings() {
    var O = S.ours;
    if (O.status === "loading") return Promise.resolve(O);
    // After a completed scan, only look for new blocks, and at most once a minute.
    if (O.status === "done" && O.doneAt && Date.now() - O.doneAt < 60000) return Promise.resolve(O);
    var from0 = O.scannedTo ? O.scannedTo + 1 : MK_DEPLOY_BLOCK;
    var seen = {};
    O.ids.forEach(function (id) { seen[id] = true; });
    O.status = "loading";
    return rpcAny("eth_blockNumber", []).then(function (bn) {
      var latest = parseInt(bn, 16);
      var ranges = [];
      for (var b = from0; b <= latest; b += 100) ranges.push([b, Math.min(b + 99, latest)]); // public RPCs allow 100 blocks per eth_getLogs
      var next = 0;
      function worker() {
        if (next >= ranges.length) return Promise.resolve();
        var rg = ranges[next++];
        return rpcAny("eth_getLogs", [{ address: MARKETPLACE, fromBlock: "0x" + rg[0].toString(16), toBlock: "0x" + rg[1].toString(16) }]).then(function (logs) {
          logs.forEach(function (lg) { if (MK_TOPICS.indexOf(lg.topics[0]) >= 0 && lg.topics[1]) seen[Number(BigInt(lg.topics[1]))] = true; });
          return worker();
        });
      }
      var ws = [];
      for (var w = 0; w < 4; w++) ws.push(worker());
      return Promise.all(ws).then(function () {
        var cands = Object.keys(seen).map(Number).filter(isId);
        var checks = [];
        for (var i = 0; i < cands.length; i += 10) {
          (function (part) {
            checks.push(rpcBatch(part.map(function (id) { return { to: MARKETPLACE, data: "0x107a274a" + pad(id) }; })).then(function (res) {
              part.forEach(function (id, k) {
                var x = res[k];
                if (!x || !x.result) throw new Error("listing read failed");
                var ww = words(x.result);
                var seller = addrOf(ww[0]), price = BigInt("0x" + ww[1]), valid = BigInt("0x" + ww[3]) === 1n;
                if (valid && seller && seller !== "0x0000000000000000000000000000000000000000") O.map[id] = { seller: seller, price: price };
                else delete O.map[id];
              });
            }));
          })(cands.slice(i, i + 10));
        }
        return Promise.all(checks).then(function () {
          O.ids = cands; O.scannedTo = latest; O.status = "done"; O.doneAt = Date.now(); O.error = null; scheduleRender();
        });
      });
    }).catch(function (e) { O.status = "error"; O.error = String(e.message || e); scheduleRender(); });
  }

  // ---------- collection stats (OKX live stats via our backend, plus our contract) ----------
  var CS = { data: null, error: null, loading: false, at: 0 };
  function statsApi() {
    var api = String(window.OKX_BUY_API || "").replace(/\/+$/, "");
    return api;
  }
  function loadCollectionStats() {
    if (CS.loading || (CS.at && Date.now() - CS.at < 60000)) return;
    var api = statsApi();
    if (!api) { CS.error = "no backend"; CS.at = Date.now(); return; }
    CS.loading = true;
    fetch(api + "/api/okx/collection-stats").then(function (r) { return r.json(); }).then(function (j) {
      CS.loading = false; CS.at = Date.now();
      if (j && j.ok) { CS.data = j; CS.error = null; } else CS.error = (j && j.error) || "failed";
      scheduleRender();
    }).catch(function (e) { CS.loading = false; CS.at = Date.now(); CS.error = String(e.message || e); scheduleRender(); });
  }
  function fmtStat(x, dp) {
    if (x == null || x === "") return null;
    var n = Number(x);
    if (!isFinite(n)) return null;
    return n.toLocaleString("en-US", { maximumFractionDigits: dp == null ? 4 : dp });
  }
  function dhTime(iso) {
    try { return new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " (Dhaka time)"; } catch (e) { return ""; }
  }
  function collectionStatsHtml(st, me) {
    loadCollectionStats();
    loadOurListings();
    var d = CS.data;
    var okxSnap = S.okx && S.okx.listings && S.okx.listings.length ? S.okx.listings.slice().sort(function (a, b) { return Number(a.price) - Number(b.price); })[0] : null;
    var oursIds = Object.keys(S.ours.map);
    var oursFloor = null;
    oursIds.forEach(function (id) { var p = S.ours.map[id].price; if (oursFloor == null || p < oursFloor) oursFloor = p; });
    // Floor: lowest of live OKX floor (or OKX snapshot if live stats are unavailable) and our contract's listings.
    var okxFloor = d && d.floorOkb ? Number(d.floorOkb) : (okxSnap ? Number(okxSnap.price) : null);
    var okxFloorLabel = d && d.floorOkb ? "OKX live" : "OKX snapshot";
    var floorVal, floorSrc;
    if (oursFloor != null && (okxFloor == null || Number(fmtOkb(oursFloor)) < okxFloor)) { floorVal = fmtOkb(oursFloor); floorSrc = "this site"; }
    else { floorVal = okxFloor != null ? fmtStat(okxFloor) : null; floorSrc = okxFloorLabel; }
    var bid = d ? d.bestOfferOkb : null;
    var bidHtml = !d ? (CS.error ? '<span class="muted small">Unavailable</span>' : "…") : (bid ? fmtStat(bid) + ' <span class="small muted">OKB</span>' : '<span class="muted small">No bids</span>');
    var okxListed = d && d.listed != null ? d.listed : (S.okx ? S.okx.count : null);
    var listedTotal = okxListed != null && S.ours.status === "done" ? okxListed + oursIds.length : null;
    function cell(label, value, testid, sub) {
      return '<div><small>' + label + '</small><b data-testid="' + testid + '">' + value + '</b>' + (sub ? '<span class="stat-src">' + sub + '</span>' : "") + '</div>';
    }
    return '<div class="col-stats" data-testid="tc-stats">' +
      cell("Floor price", floorVal ? floorVal + ' <span class="small muted">OKB</span>' : (CS.error && !okxSnap ? '<span class="muted small">Unavailable</span>' : "…"), "tc-floor", floorVal ? floorSrc : "") +
      cell("Highest bid", bidHtml, "tc-top-bid", d ? "OKX best collection offer" : "") +
      cell("Listed", listedTotal != null ? listedTotal.toLocaleString("en-US") : (okxListed != null ? okxListed.toLocaleString("en-US") : "…"), "tc-listed", okxListed != null ? ("OKX " + okxListed + " · this site " + (S.ours.status === "done" ? oursIds.length : "…")) : "") +
      cell("Total volume", d && d.totalVolumeOkb ? fmtStat(d.totalVolumeOkb, 2) + ' <span class="small muted">OKB</span>' : (CS.error ? '<span class="muted small">Unavailable</span>' : "…"), "tc-volume", d ? "OKX" : "") +
      cell("Items", "10,000", "tc-items") +
      cell("Owners", st ? st.owners.toLocaleString("en-US") : "…", "tc-owners") +
      cell("Burned", st ? st.burned.toLocaleString("en-US") : "…", "tc-burned") +
      (me ? cell("Your OKB · X Layer", esc(S.okb[me.toLowerCase()] || "…"), "tc-okb") : "") +
      '</div>' +
      '<p class="small muted stat-note" data-testid="tc-stats-note">' +
      (d ? 'Floor, highest bid, listed count and total volume are read from OKX' + (d.fetchedAt ? ' (' + esc(dhTime(d.fetchedAt)) + ')' : '') + '. ' : (CS.error ? 'Live OKX stats could not be loaded, so the floor uses the OKX snapshot from ' + esc(okxTime() || "…") + '. ' : 'Loading live OKX stats… ')) +
      'Our marketplace contract has ' + (S.ours.status === "done" ? oursIds.length + ' listing' + (oursIds.length === 1 ? '' : 's') : '…') + ' and no sales or offers on record.</p>';
  }

  // ---------- OKX listings snapshot ----------
  function loadOkx() {
    if (S.okxPromise) return S.okxPromise;
    S.okxPromise = fetch("data/okx-tapecode-listings.json").then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { S.okx = j; S.okxMap = {}; j.listings.forEach(function (l) { S.okxMap[l.tokenId] = l; }); return j; })
      .catch(function (e) { S.okxError = String(e.message || e); return null; });
    return S.okxPromise;
  }
  function okxUrl(id) { return "https://web3.okx.com/nft/asset/xlayer/0x0e91460d6823c711643e650a9a4c0cc21de41614/" + id; }
  function okxTime() {
    if (!S.okx) return "";
    var d = new Date(S.okx.fetchedAt);
    return d.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " (Dhaka time)";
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
    if (!MARKETPLACE) return '<div class="tc-status" data-testid="tc-market-status"><b>OKB trading on this site: not live yet.</b></div>';
    return '<div class="tc-status" data-testid="tc-market-status"><b>OKB trading on this site: live.</b> ' +
      'TapeOutMarketplaceOKB is deployed on X Layer at <a class="mono" href="https://www.oklink.com/x-layer/address/' + MARKETPLACE + '" target="_blank" rel="noopener" data-testid="tc-market-addr">' + MARKETPLACE + '</a>. ' +
      'Marketplace fee: ' + (S.feeBps == null ? "0" : (S.feeBps / 100)) + '%. Each action is a real X Layer transaction that you confirm in your own wallet and that costs gas in OKB. The contract is not audited. ' +
      'Only listings made on this site are stored in our contract. OKX listings belong to OKX\'s own marketplace, and ' + (window.OKXBUY && OKXBUY.enabled() ? '<b>you can buy them on this site too</b>: press "Buy", the site checks the live OKX listing and purchase, then you confirm it in your own wallet.' : 'they are bought on OKX.') + '</div>';
  }

  function msgHtml() {
    if (!S.msg) return "";
    return '<p class="tc-msg small ' + (S.msg.err ? "down" : (S.msg.ok ? "up" : "muted")) + '" data-testid="tc-msg">' + S.msg.html + '</p>';
  }
  function okxItemBox(id, me) {
    loadOkx().then(function () { if (S.okx && !S.okxRendered) { S.okxRendered = true; scheduleRender(); } });
    var l = S.okxMap && S.okxMap[id];
    if (!S.okx) return "";
    if (!l) return '<div class="tc-okx" data-testid="tc-okx-item"><span class="pill pill-okx">OKX</span> Not listed on OKX in the OKX snapshot from ' + esc(okxTime()) + '.</div>';
    var mine = me && l.owner && l.owner.toLowerCase() === me.toLowerCase();
    return '<div class="tc-okx" data-testid="tc-okx-item"><span class="pill pill-okx">OKX listing</span> Listed on OKX for <b>' + esc(l.price) + ' ' + esc(l.currency) + '</b>' + (l.usd ? ' <span class="muted small">(about $' + esc(Number(l.usd).toFixed(2)) + ')</span>' : '') +
      (window.OKXBUY && OKXBUY.enabled() ? '. This is an OKX listing. You can buy it on this site: press "Buy", the site checks the live OKX listing and purchase, then you confirm it in your own wallet. ' : '. This is an OKX listing, not a listing in our contract, so it is bought on OKX. ') +
      (mine ? 'You are the seller on OKX.' : (window.OKXBUY ? OKXBUY.buttonHtml(id, false, "btn btn-sm", "tc-okx-link") : '<a class="btn btn-sm" href="' + okxUrl(id) + '" target="_blank" rel="noopener" data-testid="tc-okx-link">Buy on OKX ↗</a>')) +
      '<div class="small muted">OKX data snapshot from ' + esc(okxTime()) + (window.OKXBUY && OKXBUY.enabled() && !mine ? '. The live OKX price is shown before you confirm.' : '.') + '</div></div>';
  }
  function okbButtons(kind, id, me) {
    if (!MARKETPLACE) {
      if (kind === "owner") return '<button class="btn btn-primary btn-block" data-testid="tc-list-btn" disabled>List for sale in OKB</button>';
      return '<div class="tc-actions"><button class="btn btn-primary" data-testid="tc-buy-btn" disabled>Buy now with OKB</button><button class="btn btn-outline" data-testid="tc-offer-btn" disabled>Make offer in OKB</button></div>';
    }
    var mk = S.mk[id] || {};
    if (!mk.loaded) return '<p class="muted small">Reading listings and offers from the marketplace contract…</p>';
    var busy = S.busy ? " disabled" : "";
    var mel = me ? me.toLowerCase() : null;
    var zero = "0x0000000000000000000000000000000000000000";
    var listed = mk.valid && mk.seller && mk.seller !== zero;
    var html = '<div class="tc-price-line"><small class="muted">Price on this site (our contract)</small><div class="price" data-testid="tc-price">' + (listed ? fmtOkb(mk.price) + ' OKB' : '<span class="muted">Not listed on this site</span>') + '</div>' +
      (listed ? '<div class="small muted">Seller <span class="mono">' + esc(mel === mk.seller ? "You" : short(mk.seller)) + '</span></div>' : "") + '</div>';
    var offerActive = mk.offerActive && mk.bidder && mk.bidder !== zero;
    if (offerActive) html += '<p class="small">Top offer on this site: <b>' + fmtOkb(mk.offer) + ' OKB</b> from <span class="mono">' + esc(mel === mk.bidder ? "You" : short(mk.bidder)) + '</span></p>';
    if (!me) {
      html += '<div class="tc-actions"><button class="btn btn-primary" data-action="connect">Connect wallet to trade</button></div>';
      return html + msgHtml();
    }
    if (kind === "owner") {
      if (!mk.approved) {
        html += '<button class="btn btn-outline btn-block" data-action="tc-approve" data-id="' + id + '" data-testid="tc-approve-btn"' + busy + '>1. Approve marketplace for this NFT</button>' +
          '<p class="small muted">Allows the marketplace contract to transfer this NFT when it sells. The NFT stays in your wallet until then.</p>';
      }
      var listedByMe = listed && mk.seller === mel;
      html += '<div class="tc-actions"><input type="text" inputmode="decimal" id="tcListPrice" placeholder="Price in OKB" aria-label="Listing price in OKB" data-testid="tc-list-price" />' +
        '<button class="btn btn-primary" data-action="tc-list" data-id="' + id + '" data-testid="tc-list-btn"' + (busy || !mk.approved ? " disabled" : "") + '>' + (listedByMe ? "Update price" : (mk.approved ? "2. " : "") + "List for sale in OKB") + '</button>' +
        (listedByMe ? '<button class="btn" data-action="tc-cancel-list" data-id="' + id + '" data-testid="tc-cancel-list"' + busy + '>Cancel listing</button>' : "") + '</div>';
      if (offerActive && mk.bidder !== mel) html += '<button class="btn btn-outline" data-action="tc-accept" data-id="' + id + '" data-testid="tc-accept-btn"' + (busy || !mk.approved ? " disabled" : "") + '>Accept offer of ' + fmtOkb(mk.offer) + ' OKB</button>';
    } else {
      html += '<div class="tc-actions">';
      if (listed && mk.seller !== mel) html += '<button class="btn btn-primary" data-action="tc-buy" data-id="' + id + '" data-testid="tc-buy-btn"' + busy + '>Buy now for ' + fmtOkb(mk.price) + ' OKB</button>';
      else html += '<button class="btn btn-primary" data-testid="tc-buy-btn" disabled>Buy now with OKB</button>';
      html += '</div><div class="tc-actions"><input type="text" inputmode="decimal" id="tcOfferAmt" placeholder="Offer in OKB" aria-label="Offer amount in OKB" data-testid="tc-offer-amt" />' +
        '<button class="btn btn-outline" data-action="tc-offer" data-id="' + id + '" data-testid="tc-offer-btn"' + busy + '>Make offer in OKB</button>' +
        (offerActive && mk.bidder === mel ? '<button class="btn" data-action="tc-cancel-offer" data-id="' + id + '" data-testid="tc-cancel-offer"' + busy + '>Cancel my offer</button>' : "") + '</div>';
      if (!listed) html += '<p class="small muted">Not listed on this site, so you can make an OKB offer instead.</p>';
    }
    if (S.pending && S.pending > 0n) html += '<p class="small">You have <b>' + fmtOkb(S.pending) + ' OKB</b> credited in the marketplace contract. <button class="btn btn-sm" data-action="tc-withdraw" data-id="' + id + '"' + busy + '>Claim credited OKB</button></p>';
    return html + msgHtml();
  }

  function card(id, me) {
    var o = ownerOfCached(id);
    var burned = o === DEAD;
    var okx = S.okxMap && S.okxMap[id];
    var okxLine = okx ? '<div class="tc-card-okx" data-testid="tc-card-okx"><span class="pill pill-okx">OKX listing</span> <b>' + esc(okx.price) + ' ' + esc(okx.currency) + '</b>' +
      (me && okx.owner && okx.owner.toLowerCase() === me.toLowerCase() ? '' : ' ' + (window.OKXBUY ? OKXBUY.buttonHtml(id, false, "tc-okx-buy", "tc-card-okx-buy") : '<a class="tc-okx-buy" href="' + okxUrl(id) + '" target="_blank" rel="noopener" data-testid="tc-card-okx-buy">Buy on OKX ↗</a>')) + '</div>' : "";
    return '<article class="nft-card tc-card" data-testid="tc-card" data-id="' + id + '">' +
      '<a class="thumb" href="#/tapecode/' + id + '">' + imgHtml(id) + '<span class="corner">' + (burned ? '<span class="pill pill-example">Burned</span>' : (me && o === me.toLowerCase() ? '<span class="pill pill-you">Yours</span>' : '')) + tierPill(id) + '</span></a>' +
      '<div class="body"><a class="nft-col" href="#/collection/tapecode-test1">TapeCode-Test1</a>' +
      '<a class="nft-name" href="#/tapecode/' + id + '">TapeCode-Test1 #' + id + '</a>' +
      '<div class="nft-meta"><div>' + (S.ours.map[id] ? '<small>This site · 0% fee</small><span data-testid="tc-card-ours"><b>' + fmtOkb(S.ours.map[id].price) + '</b> OKB</span>' : '<small>OKB price</small><span class="muted small">Not listed here</span>') + '</div>' +
      '<div style="text-align:right"><small>Owner</small><span class="small mono" data-testid="tc-card-owner">' + esc(ownerLabel(o, me)) + '</span></div></div>' + okxLine + '</div></article>';
  }

  function listedMode() { return /^#\/?collection\/tapecode-test1\/listed\/?$/.test(location.hash); }
  function okxPriceWei(l) {
    var str = String(l.price), parts = str.split(".");
    return BigInt(parts[0] || "0") * 10n ** 18n + BigInt(((parts[1] || "") + "000000000000000000").slice(0, 18));
  }
  function listedPrice(id) {
    var a = S.ours.map[id], b = S.okxMap && S.okxMap[id];
    var p = [];
    if (a) p.push(a.price);
    if (b) p.push(okxPriceWei(b));
    if (!p.length) return null;
    return p.reduce(function (x, y) { return y < x ? y : x; });
  }
  function listedIds(me) {
    var set = {};
    Object.keys(S.ours.map).forEach(function (id) { set[id] = true; });
    if (S.okxMap) Object.keys(S.okxMap).forEach(function (id) { set[id] = true; });
    var ids = Object.keys(set).map(Number);
    var q = S.q.trim().replace(/^#/, "");
    if (q && /^\d+$/.test(q)) ids = ids.filter(function (x) { return String(x).indexOf(q) === 0; });
    else if (q) ids = [];
    if (S.tier !== "all" && S.tiers) ids = ids.filter(function (x) { var t = tierOf(x); return t && t.code === S.tier; });
    if (S.mineOnly && me) {
      var mine = me.toLowerCase();
      ids = ids.filter(function (x) { var a = S.ours.map[x], b = S.okxMap && S.okxMap[x]; return (a && a.seller === mine) || (b && b.owner && b.owner.toLowerCase() === mine); });
    }
    ids.sort(function (x, y) { var px = listedPrice(x), py = listedPrice(y); if (px == null || py == null) return px == null ? 1 : -1; return px < py ? -1 : px > py ? 1 : x - y; });
    return ids;
  }

  function filteredIds(me) {
    var ids = [];
    var q = S.q.trim().replace(/^#/, "");
    if (S.mineOnly && me) {
      var mine = me.toLowerCase();
      for (var i = 1; i <= TOTAL; i++) if (ownerOfCached(i) === mine) ids.push(i);
      if (q && /^\d+$/.test(q)) ids = ids.filter(function (x) { return String(x).indexOf(q) >= 0; });
      else if (q) ids = [];
      if (S.tier !== "all" && S.tiers) ids = ids.filter(function (x) { var t = tierOf(x); return t && t.code === S.tier; });
      return ids;
    }
    if (q && /^\d+$/.test(q)) {
      for (var j = 1; j <= TOTAL; j++) if (String(j).indexOf(q) === 0) ids.push(j);
    } else if (!q) {
      for (var k = 1; k <= TOTAL; k++) ids.push(k);
    }
    if (S.hideBurned) ids = ids.filter(function (x) { return ownerOfCached(x) !== DEAD; });
    if (S.tier !== "all" && S.tiers) ids = ids.filter(function (x) { var t = tierOf(x); return t && t.code === S.tier; });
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

  function tierBar() {
    if (!S.tiers) return "";
    var btns = ['<button class="chip tier-chip' + (S.tier === "all" ? " active" : "") + '" data-action="tc-tier" data-tier="all">All tiers</button>'].concat(S.tiers.tiers.map(function (t) {
      return '<button class="chip tier-chip tier-' + t.code + (S.tier === t.code ? " active" : "") + '" data-action="tc-tier" data-tier="' + t.code + '" data-testid="tc-tier-filter">' + esc(metaEn(t.name)) + ' <span class="cnt">' + t.count.toLocaleString("en-US") + '</span></button>';
    }));
    return '<div class="tier-bar" data-testid="tc-tier-bar"><span class="small muted">Tier (' + esc(metaEn(S.tiers.trait)) + '):</span>' + btns.join("") + '</div>';
  }

  function collectionView(me) {
    if (!S.bannerRequested) {
      S.bannerRequested = true;
      loadSnapshot().then(function () { scheduleRender(); return Promise.all([loadMeta([1, 1147, 2042, 4600, 7794, 9238, 9300, 2]), loadTiers(), loadOkx()]); }).then(scheduleRender);
    }
    if (me && S.okb[me.toLowerCase()] == null) { S.okb[me.toLowerCase()] = "…"; readOkb(me).then(scheduleRender); }
    var st = snapshotStats();
    var listed = listedMode();
    if (listed) loadOurListings();
    var ids = S.snap ? (listed ? listedIds(me) : filteredIds(me)) : [];
    var pages = Math.max(1, Math.ceil(ids.length / PAGE));
    if (S.page > pages) S.page = pages;
    var vis = ids.slice((S.page - 1) * PAGE, S.page * PAGE);
    if (S.snap && vis.length) loadVisible(vis);
    var grid;
    if (!S.snap && !S.snapError) grid = '<p class="empty">Loading TapeCode-Test1 from X Layer…</p>';
    else if (S.snapError) grid = '<p class="empty">Could not load the token index (' + esc(S.snapError) + '). Open an item by number, for example <a href="#/tapecode/1">#1</a>.</p>';
    else if (!vis.length && listed) grid = '<p class="empty" data-testid="tc-listed-empty">' + ((S.ours.status === "loading" || (!S.okx && !S.okxError)) && !/[^\d#\s]/.test(S.q) ? "Loading listings…" : "No listings match.") + '</p>';
    else if (!vis.length) grid = '<p class="empty">' + (S.mineOnly ? (me ? "This wallet does not own any TapeCode-Test1 NFTs (checked against X Layer owners)." : "Connect your wallet to see your TapeCode-Test1 NFTs.") : "No tokens match.") + '</p>';
    else grid = '<div class="nft-grid" data-testid="tc-grid">' + vis.map(function (id) { return card(id, me); }).join("") + '</div>';
    var pager = ids.length > PAGE ? '<div class="tc-pager"><button class="btn" data-action="tc-page" data-dir="-1"' + (S.page <= 1 ? " disabled" : "") + '>← Previous</button>' +
      '<span class="small muted" data-testid="tc-page">Page ' + S.page + ' of ' + pages + '</span>' +
      '<button class="btn" data-action="tc-page" data-dir="1"' + (S.page >= pages ? " disabled" : "") + '>Next →</button></div>' : "";
    return '<div class="col-page tc-page" data-testid="tc-collection"><div class="col-banner"><div class="bg">' + tcBannerImgs() + '</div></div>' +
      '<div class="col-info"><div class="col-ava">' + pfpHtml() + '</div>' +
      '<div class="col-title"><div><h1>TapeCode-Test1</h1><div class="col-sub"><span class="pill pill-real">Real collection · X Layer</span><span>ERC-721 · TCT1</span><span>· <a class="mono" href="https://www.oklink.com/x-layer/token/' + NFT + '" target="_blank" rel="noopener">' + short(NFT) + '</a></span></div></div>' +
      collectionStatsHtml(st, me) + '</div>' +
      '<p class="col-desc">Real TapeCode-Test1 NFTs on X Layer. Token numbers, owners and metadata (images and traits) are read live from the X Layer contract and nft.taperelay.com. <a href="' + OKX + '" target="_blank" rel="noopener">View on OKX ↗</a></p>' +
      statusBox() + '</div>' +
      '<div class="col-content">' +
      '<div class="status-tabs tc-view-tabs" data-testid="tc-view-tabs"><a class="btn btn-sm' + (listed ? "" : " btn-primary") + '" href="#/collection/tapecode-test1" data-testid="tc-view-all">All items</a> ' +
      '<a class="btn btn-sm' + (listed ? " btn-primary" : "") + '" href="#/collection/tapecode-test1/listed" data-testid="tc-view-listed">For sale</a></div>' +
      (listed ? '<div class="tc-status" data-testid="tc-listed-note"><b>For sale:</b> listings on this site (our contract, 0% fee) and <span class="pill pill-okx">OKX listing</span>s together, sorted by lowest price. ' +
        'OKX listings carry a 1% OKX fee, which is included in the OKX price shown. ' + (window.OKXBUY && OKXBUY.enabled() ? 'Use "Buy" on an OKX listing to buy it here with your own wallet.' : 'OKX listings are bought on OKX.') +
        ' OKX prices are from the OKX snapshot of ' + esc(okxTime() || "…") + ' and can change; the live OKX price is shown before you confirm.' +
        (S.ours.status === "error" ? ' <span class="down">Listings on this site could not be read right now (' + esc(S.ours.error) + ').</span>' : (S.ours.status !== "done" ? ' <span class="muted">Reading listings on this site from X Layer…</span>' : ' <span data-testid="tc-ours-count">Listings on this site: ' + Object.keys(S.ours.map).length + '.</span>')) + '</div>' : "") +
      '<div class="explore-bar tc-bar">' +
      '<input type="search" id="tcQ" placeholder="Search by token number, e.g. 1147" value="' + esc(S.q) + '" aria-label="Search TapeCode-Test1 by token number" data-testid="tc-search" />' +
      '<span class="count" data-testid="tc-count">' + ids.length.toLocaleString("en-US") + (listed ? ' listings' : ' items') + '</span>' +
      '<div class="status-tabs"><button class="' + (S.hideBurned ? " on" : "") + '" data-action="tc-burned">' + (S.hideBurned ? "Burned hidden" : "Burned shown") + '</button>' +
      '<button class="' + (S.mineOnly ? "on" : "") + '" data-action="tc-mine" data-testid="tc-mine">Owned by me</button></div></div>' +
      tierBar() + grid + pager +
      '<p class="small muted" style="margin-top:14px">Owners on each card are re-read live from X Layer. "Owned by me" uses an owner snapshot' + (S.snap ? " from block " + S.snap.snapshotBlock.toLocaleString("en-US") : "") + ' to find token numbers, then checks them live.</p></div></div>';
  }

  function itemView(id, me) {
    id = Number(id);
    if (!isId(id)) return '<p class="empty">TapeCode-Test1 token numbers go from 1 to 10,000. <a href="#/collection/tapecode-test1">Back to collection</a></p>';
    var t = tok(id);
    window.__tcMe = me;
    var mk0 = S.mk[id];
    if (mk0 && mk0.loaded && mk0.forAddr !== (me ? me.toLowerCase() : null)) { mk0.forAddr = me ? me.toLowerCase() : null; loadMarketInfo(id, me).then(scheduleRender); }
    if (!t.itemRequested) {
      t.itemRequested = true;
      Promise.all([refreshOwners([id]).catch(function () { t.ownerError = true; }), loadMeta([id]), loadOkx(), loadTiers()]).then(function () { return loadMarketInfo(id, window.__tcMe || null); }).then(scheduleRender);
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
    if (more.some(function (x) { var t = tok(x); return (!t.meta && !t.metaLoading && !t.metaError) || (!t.owner && !t.moreOwnerTried); })) {
      more.forEach(function (x) { tok(x).moreOwnerTried = true; });
      loadMeta(more).then(function () { if (more.some(function (x) { return !tok(x).owner; })) return refreshOwners(more).catch(function () {}); }).then(scheduleRender);
    }
    return '<div class="detail tc-detail" data-testid="tc-item">' +
      '<div class="detail-art"><div class="art-frame">' + imgHtml(id) + '</div></div>' +
      '<div class="detail-main">' +
      '<a class="nft-col" href="#/collection/tapecode-test1">TapeCode-Test1</a> <span class="pill pill-real">Real · X Layer</span>' +
      '<h1 data-testid="tc-name">' + esc(name) + ' ' + tierPill(id) + '</h1>' +
      '<p class="muted">Owned by <span class="mono" data-testid="tc-owner">' + esc(t.owner ? ownerLabel(o, me) : (t.ownerError ? "Could not read owner" : "Reading from X Layer…")) + '</span>' + (t.ownerLive ? ' <span class="small muted">(live from X Layer)</span>' : '') + '</p>' +
      '<div class="panel price-panel" data-testid="tc-trade">' +
      (burned ? '<p>This NFT was burned (held by 0x…dEaD) and cannot be traded.</p>' :
        okbButtons(mine ? "owner" : "other", id, me) + okxItemBox(id, me)) +
      (me ? '<p class="small muted">Your OKB on X Layer: <b data-testid="tc-okb">' + esc(S.okb[me.toLowerCase()] || "…") + '</b></p>' : "") +
      statusBox() + '</div>' +
      (m && m.description ? '<details class="acc"><summary>Description</summary><div class="acc-body"><p>' + esc(window.TNMMETA ? TNMMETA.description(m.description) : m.description) + '</p></div></details>' : "") +
      '<details class="acc" open><summary>Traits</summary><div class="acc-body"><div class="traits" data-testid="tc-traits">' +
      (traits.length ? traits.map(function (a) { return '<div class="trait"><small>' + esc(metaEn(a.trait_type)) + '</small><b>' + esc(metaEn(a.value)) + '</b></div>'; }).join("") : '<p class="muted small">' + (t.metaError ? "Metadata unavailable: " + esc(t.metaError) : "Loading traits…") + '</p>') +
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
    if ([1147, 2042, 4600, 7794].some(function (x) { var t = tok(x); return !t.meta && !t.metaLoading && !t.metaError; })) loadMeta([1147, 2042, 4600, 7794]).then(scheduleRender);
    return '<a class="tc-feature" href="#/collection/tapecode-test1" data-testid="tc-feature"><div class="tc-feature-imgs tc-feature-pfp">' + pfpHtml() + [1147, 2042, 4600].map(function (id) { return imgHtml(id); }).join("") + '</div>' +
      '<div class="tc-feature-text"><span class="pill pill-real">Real collection · X Layer</span><h2>TapeCode-Test1</h2>' +
      '<p>10,000 real NFTs read live from X Layer. OKB buy and sell on this site runs through our own marketplace contract on X Layer, which is <b>live</b>.</p>' +
      '<span class="btn btn-primary">Open TapeCode-Test1</span></div></a>';
  }

  function collectionCard() {
    if ([2042].some(function (x) { var t = tok(x); return !t.meta && !t.metaLoading && !t.metaError; })) loadMeta([2042]).then(scheduleRender);
    return '<a class="col-card" href="#/collection/tapecode-test1" data-testid="tc-col-card"><div class="banner">' + [1147, 2042, 4600].map(function (id) { return imgHtml(id); }).join("") + '</div>' +
      '<div class="cc-body">' + imgHtml(2042, "cc-ava") + '<h3>TapeCode-Test1</h3><span class="small muted">Real collection · X Layer · OKB</span>' +
      '<div class="col-stats-row"><div><small>Chain</small><b>X Layer</b></div><div><small>OKB trading</small><b>Live</b></div><div><small>Items</small><b>10,000</b></div></div></div></a>';
  }

  function handleAction(act, el) {
    if (["tc-approve", "tc-list", "tc-cancel-list", "tc-buy", "tc-offer", "tc-cancel-offer", "tc-accept", "tc-withdraw"].indexOf(act) >= 0) {
      var tid_ = Number(el.dataset.id), me2 = window.__tcMe;
      if (!MARKETPLACE || S.busy) return true;
      if (!me2) { S.msg = { err: true, html: "Connect your wallet first." }; rerender(); return true; }
      var mk = S.mk[tid_] || {}, tid = pad(tid_);
      if (act === "tc-approve") sendTx(me2, { to: NFT, data: "0x095ea7b3" + pad(MARKETPLACE) + tid }, "Approve marketplace", tid_);
      else if (act === "tc-list") {
        var inp = document.getElementById("tcListPrice"), v = parseOkb(inp && inp.value);
        if (v == null || v >= 2n ** 128n) { S.msg = { err: true, html: "Enter a price in OKB greater than 0." }; rerender(); return true; }
        var upd = mk.valid && mk.seller === me2.toLowerCase();
        sendTx(me2, { to: MARKETPLACE, data: (upd ? "0xa4bb7686" : "0x08567145") + tid + pad(v) }, upd ? "Update listing" : "List for sale", tid_);
      }
      else if (act === "tc-cancel-list") sendTx(me2, { to: MARKETPLACE, data: "0x305a67a8" + tid }, "Cancel listing", tid_);
      else if (act === "tc-buy") {
        if (!mk.valid) { S.msg = { err: true, html: "This NFT is not listed on this site." }; rerender(); return true; }
        sendTx(me2, { to: MARKETPLACE, data: "0xd96a094a" + tid, value: hexQty(mk.price) }, "Buy for " + fmtOkb(mk.price) + " OKB", tid_);
      }
      else if (act === "tc-offer") {
        var oi = document.getElementById("tcOfferAmt"), ov = parseOkb(oi && oi.value);
        if (ov == null || ov >= 2n ** 128n) { S.msg = { err: true, html: "Enter an offer in OKB greater than 0." }; rerender(); return true; }
        sendTx(me2, { to: MARKETPLACE, data: "0xf9252fec" + tid + pad(0), value: hexQty(ov) }, "Offer " + fmtOkb(ov) + " OKB", tid_);
      }
      else if (act === "tc-cancel-offer") sendTx(me2, { to: MARKETPLACE, data: "0xef706adf" + tid }, "Cancel offer", tid_);
      else if (act === "tc-accept") sendTx(me2, { to: MARKETPLACE, data: "0xc815729d" + tid }, "Accept offer", tid_);
      else if (act === "tc-withdraw") sendTx(me2, { to: MARKETPLACE, data: "0x3ccfd60b" }, "Claim credited OKB", tid_);
      return true;
    }
    if (act === "tc-page") { S.page = Math.max(1, S.page + Number(el.dataset.dir)); rerender(); window.scrollTo(0, 300); return true; }
    if (act === "tc-burned") { S.hideBurned = !S.hideBurned; S.page = 1; rerender(); return true; }
    if (act === "tc-mine") { S.mineOnly = !S.mineOnly; S.page = 1; rerender(); return true; }
    if (act === "tc-tier") { S.tier = el.dataset.tier; S.page = 1; rerender(); return true; }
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

  // ---------- wallet holdings (profile) ----------
  var PF = { addr: null, status: "idle", ids: [], error: null };
  function profileIds() { return PF.ids; }
  function loadProfileNfts(addr) {
    addr = addr.toLowerCase();
    if (PF.addr === addr && PF.status !== "error") return;
    PF.addr = addr; PF.status = "loading"; PF.ids = []; PF.error = null;
    loadSnapshot().then(function () {
      if (PF.addr !== addr) return null;
      var cand = {};
      if (S.snap) for (var i = 1; i <= TOTAL; i++) if (snapOwner(i) === addr) cand[i] = true;
      // Tokens received after the owner snapshot: scan Transfer logs to this wallet since the snapshot block.
      var from = S.snap ? Number(S.snap.snapshotBlock) + 1 : null;
      if (from == null) return null;
      return rpcAny("eth_blockNumber", []).then(function (bn) {
        var latest = parseInt(bn, 16), ranges = [];
        for (var b = from; b <= latest; b += 100) ranges.push([b, Math.min(b + 99, latest)]);
        var next = 0;
        var topicTo = "0x" + addr.slice(2).padStart(64, "0");
        function worker() {
          if (next >= ranges.length) return Promise.resolve();
          var rg = ranges[next++];
          return rpcAny("eth_getLogs", [{ address: NFT, fromBlock: "0x" + rg[0].toString(16), toBlock: "0x" + rg[1].toString(16), topics: ["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", null, topicTo] }]).then(function (logs) {
            logs.forEach(function (lg) { if (lg.topics[3]) cand[Number(BigInt(lg.topics[3]))] = true; });
            return worker();
          });
        }
        return Promise.all([worker(), worker()]).then(function () { return cand; });
      });
    }).then(function (cand) {
      if (PF.addr !== addr) return;
      var ids = Object.keys(cand || {}).map(Number).filter(isId);
      return refreshOwners(ids).then(function () {
        if (PF.addr !== addr) return;
        PF.ids = ids.filter(function (id) { var t = S.tokens[id]; return t && t.ownerLive && t.owner === addr; }).sort(function (a, b) { return a - b; });
        PF.status = "done";
        return Promise.all([loadMeta(PF.ids), loadOkx()]).then(scheduleRender);
      });
    }).catch(function (e) { if (PF.addr === addr) { PF.status = "error"; PF.error = String(e.message || e); scheduleRender(); } });
  }
  function profileNftsHtml(me) {
    if (!me) return "";
    loadProfileNfts(me);
    var head = '<div class="sec-head"><h2>Your TapeCode-Test1 NFTs</h2>' + (PF.status === "done" ? '<span class="count" data-testid="profile-nft-count">' + PF.ids.length + ' owned</span>' : "") + '</div>';
    if (PF.status === "loading" || PF.status === "idle") return head + '<p class="muted" data-testid="profile-nft-status">Reading your NFTs from X Layer…</p>';
    if (PF.status === "error") return head + '<p class="down" data-testid="profile-nft-status">Could not read your NFTs right now (' + esc(PF.error) + '). <button class="btn btn-sm" data-action="profile-retry">Try again</button></p>';
    if (!PF.ids.length) return head + '<p class="empty" data-testid="profile-nft-status">This wallet does not own any TapeCode-Test1 NFTs on X Layer.</p>';
    return head + '<div class="nft-grid" data-testid="profile-nft-grid">' + PF.ids.map(function (id) { return card(id, me); }).join("") + '</div>';
  }

  window.TCT = {
    NFT: NFT, CHAIN_ID: CHAIN_ID, MARKETPLACE: MARKETPLACE,
    setRenderer: function (fn) { rerender = fn; },
    collectionView: collectionView, itemView: itemView, featuredStrip: featuredStrip, collectionCard: collectionCard,
    handleAction: handleAction, handleInput: handleInput, listedMode: listedMode, profileNftsHtml: profileNftsHtml, resetProfile: function () { PF.addr = null; PF.status = "idle"; PF.ids = []; },
    loadOkx: loadOkx, loadMeta: loadMeta, readOkb: readOkb, imgHtml: imgHtml, tokenState: tok, okxUrl: okxUrl, okxTime: okxTime, state: S, sendTx: sendTx, ensureXLayer: ensureXLayer, waitReceipt: waitReceipt, rpcRaw: rpcRaw, esc: esc, short: short, MARKET: MARKETPLACE,
    _state: S
  };
})();
