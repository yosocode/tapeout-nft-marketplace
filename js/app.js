(function () {
  "use strict";
  var L = window.TNM, Art = window.TNMArt;
  var STORE_MARKET = "tnm.market.v1";

  var state = {
    market: loadMarket(),
    wallet: { connected: false, address: null, chainId: null, balance: null, error: null },
    filter: { collection: "all", status: "all", q: "", sort: "newest", min: "", max: "", traits: {} },
    filtersOpen: false, view: "grid", colTab: "items", heroIdx: 0, actFilter: "all",
    profileTab: "owned",
    mintPick: "sigils",
    lastMint: null
  };

  function $(sel, el) { return (el || document).querySelector(sel); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function fmt(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  var TEST = "faucet $BEM (test)";

  function loadMarket() {
    try {
      var raw = localStorage.getItem(STORE_MARKET);
      if (raw) { var s = JSON.parse(raw); if (s && s.version === L.VERSION && Array.isArray(s.nfts)) return s; }
    } catch (e) {}
    return L.newMarketState(Date.now());
  }
  function saveMarket() { try { localStorage.setItem(STORE_MARKET, JSON.stringify(state.market)); } catch (e) {} }

  var toastTimer;
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3600);
  }
  function openModal(html) { $("#modal").innerHTML = html; $("#modalBackdrop").hidden = false; }
  function closeModal() { $("#modalBackdrop").hidden = true; }
  $("#modalBackdrop").addEventListener("click", function (e) { if (e.target === this) closeModal(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("#modalBackdrop").hidden) closeModal(); });

  function me() { return state.wallet.connected ? state.wallet.address : null; }
  function myFaucet() { return me() ? L.faucetBalance(state.market, me()) : 0; }
  function img(nft, cls) { return '<img class="' + (cls || "") + '" src="' + Art.dataUri(nft) + '" alt="' + esc(nft.name) + ' artwork" loading="lazy" />'; }
  function who(owner) { return L.ownerLabel(owner, me()); }
  function isMine(nft) { return !!me() && nft.owner === L.userOwner(me()); }

  function ago(iso) {
    if (!iso) return "";
    var sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
    if (sec < 5) return "just now";
    if (sec < 60) return sec + "s ago";
    var min = Math.round(sec / 60);
    if (min < 60) return min + "m ago";
    var h = Math.round(min / 60);
    if (h < 24) return h + "h ago";
    return Math.round(h / 24) + "d ago";
  }

  // ---------- Header ----------
  function renderHeader() {
    var a = $("#accountArea");
    if (!state.wallet.connected) {
      a.innerHTML = '<button class="btn btn-primary" data-action="connect" data-testid="header-connect">Connect wallet</button>';
    } else {
      a.innerHTML =
        '<span class="bal bal-real" title="Real on-chain $BEM on BNB Chain (read-only)"><small>Real $BEM · on-chain</small><span data-testid="header-real">' + esc(state.wallet.balance || "…") + '</span></span>' +
        '<a class="btn mono" href="#/profile" data-testid="header-address" title="Profile">' + esc(L.shortAddress(state.wallet.address)) + '</a>' +
        '<button class="btn btn-ghost btn-sm" data-action="disconnect" title="Disconnect">Disconnect</button>';
    }
    var gq = $("#globalQ");
    if (gq && document.activeElement !== gq) gq.value = state.filter.q;
  }

  function currentRoute() {
    var h = location.hash.replace(/^#\/?/, "");
    var parts = h.split("/").filter(Boolean);
    return { name: parts[0] || "home", arg: parts[1] ? decodeURIComponent(parts[1]) : null };
  }

  // ---------- Pieces ----------
  function connectPrompt(text) {
    if (state.wallet.connected) return "";
    return '<div class="notice" data-testid="connect-prompt"><b>Main account</b><p>' + esc(text || "Connect a browser wallet (MetaMask or Rabby) to claim faucet $BEM (test) and to mint, buy, sell and make offers.") + '</p>' +
      (window.ethereum ? '<button class="btn btn-primary" data-action="connect" style="margin-top:10px">Connect wallet</button>' : '<p>No browser wallet detected. Install MetaMask or Rabby, then reload this page.</p>') +
      (state.wallet.error ? '<p class="error">' + esc(state.wallet.error) + '</p>' : '') + '</div>';
  }

  function colItems(id) { return state.market.nfts.filter(function (n) { return n.collectionId === id; }); }
  function topOffer(n) { return n.offers.length ? Math.max.apply(null, n.offers.map(function (o) { return o.amount; })) : null; }
  function lastSale(nftId) {
    var a = state.market.activity.find(function (x) { return x.nftId === nftId && (x.type === "buy" || x.type === "sale"); });
    return a ? a.amount : null;
  }
  function collectionMarket(id) {
    var m = state.market, items = colItems(id), ids = {};
    items.forEach(function (n) { ids[n.id] = 1; });
    var owners = {}; items.forEach(function (n) { owners[n.owner] = 1; });
    var vol = 0, sales = 0, top = null;
    m.activity.forEach(function (a) { if (ids[a.nftId] && (a.type === "buy" || a.type === "sale")) { vol += a.amount || 0; sales++; } });
    items.forEach(function (n) { n.offers.forEach(function (o) { if (top == null || o.amount > top) top = o.amount; }); });
    var listed = items.filter(function (n) { return n.listed; }).length;
    return { items: items.length, listed: listed, listedPct: items.length ? listed / items.length : 0, floor: L.floorPrice(m, id), owners: Object.keys(owners).length, volume: L.round2(vol), sales: sales, topOffer: top };
  }
  function bem(v) { return v == null ? '<span class="muted">—</span>' : '<span class="bem">' + fmt(v) + '</span>'; }
  function check() { return '<span class="check" title="Example collection">✓</span>'; }

  function nftCard(n) {
    var col = L.findCollection(n.collectionId);
    var mine = isMine(n);
    var quick = "";
    if (state.wallet.connected && n.listed && !mine) quick = '<div class="quick"><button class="btn btn-primary" data-action="buy" data-id="' + esc(n.id) + '">Buy now</button><a class="btn" href="#/nft/' + esc(n.id) + '">View</a></div>';
    else if (mine) quick = '<div class="quick"><a class="btn btn-outline" href="#/nft/' + esc(n.id) + '">' + (n.listed ? "Edit listing" : "List for sale") + '</a></div>';
    else quick = '<div class="quick"><a class="btn" href="#/nft/' + esc(n.id) + '">View item</a></div>';
    var to = topOffer(n);
    return '<article class="nft-card" data-testid="nft-card" data-id="' + esc(n.id) + '">' +
      '<a class="thumb" href="#/nft/' + esc(n.id) + '">' + img(n) +
      '<span class="corner">' + (mine ? '<span class="pill pill-you">Yours</span>' : '') + (!n.example ? '<span class="pill pill-test">Minted</span>' : '') + '</span>' + quick + '</a>' +
      '<div class="body"><a class="nft-col" href="#/collection/' + esc(col.id) + '">' + esc(col.name) + '</a>' +
      '<a class="nft-name" href="#/nft/' + esc(n.id) + '">' + esc(n.name) + '</a>' +
      '<div class="nft-meta"><div>' + (n.listed ? '<small>Price</small><span class="price">' + bem(n.price) + '</span>' : '<small>Price</small><span class="muted">Not listed</span>') + '</div>' +
      '<div style="text-align:right">' + (to != null ? '<small>Top offer</small><span class="small">' + fmt(to) + '</span>' : '<small>Owner</small><span class="small mono">' + esc(who(n.owner)) + '</span>') + '</div></div></div></article>';
  }

  function itemsTable(list) {
    return '<div class="table-wrap rank-wrap"><table class="table items-table"><thead><tr><th>Item</th><th>Price</th><th>Top offer</th><th>Last sale</th><th>Owner</th><th>Offers</th></tr></thead><tbody>' +
      list.map(function (n) {
        return '<tr data-testid="nft-card" data-id="' + esc(n.id) + '"><td><a class="col-cell" href="#/nft/' + esc(n.id) + '">' + img(n, "thumb-sm") + '<span class="nm">' + esc(n.name) + '</span>' + (isMine(n) ? ' <span class="pill pill-you">Yours</span>' : '') + '</a></td>' +
          '<td>' + (n.listed ? bem(n.price) : '<span class="muted">—</span>') + '</td><td>' + bem(topOffer(n)) + '</td><td>' + bem(lastSale(n.id)) + '</td><td class="mono">' + esc(who(n.owner)) + '</td><td>' + n.offers.length + '</td></tr>';
      }).join("") + '</tbody></table></div>';
  }

  function rankingTable() {
    var rows = L.COLLECTIONS.map(function (c) { return { c: c, s: collectionMarket(c.id) }; }).sort(function (a, b) { return b.s.volume - a.s.volume; });
    return '<div class="rank-wrap table-wrap" data-testid="ranking"><table class="table"><thead><tr><th></th><th>Collection</th><th>Floor price</th><th>Top offer</th><th>Volume</th><th>Sales</th><th>Listed</th><th>Owners</th><th>Items</th></tr></thead><tbody>' +
      rows.map(function (r, i) {
        var ava = colItems(r.c.id)[0];
        return '<tr><td class="rank-n">' + (i + 1) + '</td><td><a class="col-cell" href="#/collection/' + r.c.id + '">' + img(ava, "ava") + esc(r.c.name) + check() + '</a></td>' +
          '<td>' + bem(r.s.floor) + '</td><td>' + bem(r.s.topOffer) + '</td><td>' + bem(r.s.volume) + '</td><td>' + r.s.sales + '</td>' +
          '<td>' + Math.round(r.s.listedPct * 100) + '% <span class="muted small">' + r.s.listed + ' / ' + r.s.items + '</span></td><td>' + r.s.owners + '</td><td>' + r.s.items + '</td></tr>';
      }).join("") + '</tbody></table></div><p class="small muted" style="margin-top:8px">All figures are from this concept site\'s local activity, in faucet $BEM (test).</p>';
  }

  function featuredCards() {
    return '<div class="feat-row">' + L.COLLECTIONS.map(function (c) {
      var s = collectionMarket(c.id), items = colItems(c.id);
      return '<a class="feat-card" href="#/collection/' + c.id + '" data-testid="collection-card"><div class="bg">' + items.slice(0, 3).map(function (n) { return img(n); }).join("") + '</div><div class="shade"></div>' +
        '<span class="tag pill pill-example">' + esc(c.theme) + '</span>' +
        '<div class="info"><b>' + esc(c.name) + check() + '</b><div class="row"><span><small>Floor</small>' + bem(s.floor) + '</span><span><small>Items</small>' + s.items + '</span><span><small>Listed</small>' + Math.round(s.listedPct * 100) + '%</span></div></div></a>';
    }).join("") + '</div>';
  }

  function homeView() {
    var m = state.market;
    var hi = state.heroIdx % L.COLLECTIONS.length;
    var c = L.COLLECTIONS[hi], s = collectionMarket(c.id);
    var bg = colItems(c.id).slice(0, 5);
    while (bg.length < 5 && bg.length) bg = bg.concat(bg);
    var listed = m.nfts.filter(function (n) { return n.listed; }).length;
    var recent = m.activity.filter(function (a) { return a.nftId; }).slice(0, 6);
    return '<section class="hero-car" data-testid="hero">' +
      '<div class="hero-bg">' + bg.slice(0, 5).map(function (n) { return img(n); }).join("") + '</div><div class="hero-shade"></div>' +
      '<div class="hero-body"><span class="hero-kicker">Featured · ' + esc(c.theme) + '</span>' +
      '<h1>' + esc(c.name) + '</h1>' +
      '<p>' + esc(c.description) + ' Trade it with <b class="test">faucet $BEM (test)</b> on this unofficial TapeOut marketplace concept.</p>' +
      '<div class="hero-actions"><a class="btn btn-primary btn-lg" href="#/collection/' + c.id + '">View collection</a><a class="btn btn-lg" href="#/explore">Explore all NFTs</a>' +
      (state.wallet.connected ? '<a class="btn btn-lg btn-test" href="#/faucet">Claim faucet</a>' : '<button class="btn btn-lg" data-action="connect" data-testid="hero-connect">Connect wallet</button>') + '</div></div>' +
      '<div class="hero-stats"><div><small>Floor</small><b>' + bem(s.floor) + '</b></div><div><small>Top offer</small><b>' + bem(s.topOffer) + '</b></div><div><small>Items</small><b>' + s.items + '</b></div></div>' +
      '<div class="hero-dots">' + L.COLLECTIONS.map(function (x, i) { return '<button class="' + (i === hi ? "on" : "") + '" data-action="hero" data-idx="' + i + '" aria-label="Show ' + esc(x.name) + '"></button>'; }).join("") + '</div>' +
      '</section>' +
      connectPrompt() +
      TCT.featuredStrip() +
      '<div class="sec-head"><h2>Featured collections</h2><a href="#/collections">See all →</a></div>' + featuredCards() +
      '<div class="sec-head"><h2>Top collections</h2><span class="small muted">Ranked by local volume · faucet $BEM (test)</span></div>' + rankingTable() +
      '<div class="sec-head"><h2>Recently listed</h2><a href="#/explore">Explore →</a></div>' +
      '<div class="nft-grid">' + m.nfts.filter(function (n) { return n.listed; }).slice(0, 12).map(nftCard).join("") + '</div>' +
      '<div class="sec-head"><h2>Latest activity</h2><a href="#/activity">All activity →</a></div>' + activityTable(recent) +
      '<p class="small muted" style="margin-top:18px">Main account only. Faucet $BEM (test) is a local test balance with no value, kept separately from your real on-chain $BEM. Mint, buy and sell here are not on-chain. <span data-testid="stat-nfts" hidden>' + m.nfts.length + '</span><span hidden>' + listed + '</span></p>';
  }

  // ---------- Explore / filters ----------
  function traitCounts(pool) {
    var map = {};
    pool.forEach(function (n) { n.traits.forEach(function (t) { var k = t.trait + "=" + t.value; map[k] = map[k] || { trait: t.trait, value: t.value, count: 0, cols: {} }; map[k].count++; map[k].cols[n.collectionId] = 1; }); });
    return map;
  }
  function applyFilters(list, f, skipTrait) {
    return list.filter(function (n) {
      if (f.collection !== "all" && n.collectionId !== f.collection) return false;
      if (f.status === "listed" && !n.listed) return false;
      if (f.status === "unlisted" && n.listed) return false;
      if (f.status === "mine" && !isMine(n)) return false;
      if (f.min !== "" && (!n.listed || n.price < Number(f.min))) return false;
      if (f.max !== "" && (!n.listed || n.price > Number(f.max))) return false;
      if (f.q && (n.name + " " + L.findCollection(n.collectionId).name + " " + n.traits.map(function (t) { return t.value; }).join(" ")).toLowerCase().indexOf(f.q.toLowerCase()) < 0) return false;
      if (!skipTrait) {
        for (var k in f.traits) if (f.traits[k] && !n.traits.some(function (t) { return t.trait + "=" + t.value === k; })) return false;
      }
      return true;
    });
  }
  function sortList(list, sort) {
    return list.slice().sort(function (a, b) {
      if (sort === "price-asc") return (a.listed ? a.price : Infinity) - (b.listed ? b.price : Infinity);
      if (sort === "price-desc") return (b.listed ? b.price : -1) - (a.listed ? a.price : -1);
      if (sort === "name") return a.name.localeCompare(b.name);
      return state.market.nfts.indexOf(b) - state.market.nfts.indexOf(a);
    });
  }

  function filterSidebar(pool, f, showCollections) {
    var tc = traitCounts(applyFilters(pool, f, true));
    var groups = {};
    Object.keys(tc).forEach(function (k) { (groups[tc[k].trait] = groups[tc[k].trait] || []).push(tc[k]); });
    var html = '<aside class="filters' + (state.filtersOpen ? " open" : "") + '" data-testid="filters"><div class="filter-head"><span>Filters</span><button class="btn btn-ghost btn-sm" data-action="clear-filters">Clear</button></div>';
    html += '<details class="fgroup" open><summary>Status</summary><div class="fin">' +
      [["all", "All"], ["listed", "Listed"], ["unlisted", "Not listed"]].concat(me() ? [["mine", "Owned by me"]] : []).map(function (s) {
        return '<button class="fopt' + (f.status === s[0] ? " on" : "") + '" data-action="fstatus" data-status="' + s[0] + '"><span class="box"></span>' + s[1] + '</button>';
      }).join("") + '</div></details>';
    html += '<details class="fgroup" open><summary>Price (faucet $BEM, test)</summary><div class="fin"><div class="range"><input type="number" id="pmin" placeholder="Min" min="0" value="' + esc(f.min) + '" aria-label="Minimum price" /><span class="muted">to</span><input type="number" id="pmax" placeholder="Max" min="0" value="' + esc(f.max) + '" aria-label="Maximum price" /></div><button class="btn btn-sm" data-action="apply-price" style="margin-top:8px">Apply</button></div></details>';
    if (showCollections) {
      html += '<details class="fgroup" open><summary>Collections</summary><div class="fin"><button class="fopt' + (f.collection === "all" ? " on" : "") + '" data-action="fcol" data-col="all"><span class="box"></span>All collections</button>' +
        L.COLLECTIONS.map(function (c) {
          var ava = colItems(c.id)[0];
          return '<button class="fopt' + (f.collection === c.id ? " on" : "") + '" data-action="fcol" data-col="' + c.id + '"><span class="box"></span>' + (ava ? img(ava) : "") + esc(c.name) + '<span class="cnt">' + colItems(c.id).length + '</span></button>';
        }).join("") + '</div></details>';
    }
    html += '<details class="fgroup"' + (showCollections && f.collection === "all" ? "" : " open") + '><summary>Traits</summary><div class="fin">';
    Object.keys(groups).sort().forEach(function (g) {
      html += '<div class="small muted" style="padding:6px 8px 2px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;font-size:11px">' + esc(g) + '</div>' +
        groups[g].sort(function (a, b) { return b.count - a.count; }).map(function (t) {
          var k = t.trait + "=" + t.value;
          return '<button class="fopt' + (f.traits[k] ? " on" : "") + '" data-action="ftrait" data-trait="' + esc(k) + '"><span class="box"></span>' + esc(t.value) + '<span class="cnt">' + t.count + '</span></button>';
        }).join("");
    });
    html += '</div></details></aside>';
    return html;
  }

  function activeFilterChips(f) {
    var chips = [];
    Object.keys(f.traits).forEach(function (k) { if (f.traits[k]) chips.push('<button class="fchip" data-action="ftrait" data-trait="' + esc(k) + '">' + esc(k.replace("=", ": ")) + ' ✕</button>'); });
    if (f.min !== "" || f.max !== "") chips.push('<button class="fchip" data-action="clear-price">Price ' + esc(f.min || "0") + " – " + esc(f.max || "∞") + ' ✕</button>');
    return chips.length ? '<div class="active-filters">' + chips.join("") + '</div>' : "";
  }

  function exploreBar(list, f, placeholder) {
    return '<div class="explore-bar">' +
      '<button class="btn filter-toggle" data-action="toggle-filters">Filters</button>' +
      '<input type="search" id="q" placeholder="' + esc(placeholder) + '" value="' + esc(f.q) + '" aria-label="Search by item or trait" />' +
      '<span class="count" data-testid="explore-count">' + list.length + ' items</span>' +
      '<div class="status-tabs"><button class="' + (f.status === "all" ? "on" : "") + '" data-action="fstatus" data-status="all">All</button><button class="' + (f.status === "listed" ? "on" : "") + '" data-action="fstatus" data-status="listed">Listed</button><button class="' + (f.status === "unlisted" ? "on" : "") + '" data-action="fstatus" data-status="unlisted">Not listed</button></div>' +
      '<select id="status" aria-label="Status" hidden><option value="all"' + (f.status === "all" ? " selected" : "") + '>All items</option><option value="listed"' + (f.status === "listed" ? " selected" : "") + '>Listed only</option><option value="unlisted"' + (f.status === "unlisted" ? " selected" : "") + '>Not listed</option>' + (me() ? '<option value="mine"' + (f.status === "mine" ? " selected" : "") + '>Owned by me</option>' : '') + '</select>' +
      '<select id="sort" aria-label="Sort"><option value="newest"' + (f.sort === "newest" ? " selected" : "") + '>Recently added</option><option value="price-asc"' + (f.sort === "price-asc" ? " selected" : "") + '>Price low to high</option><option value="price-desc"' + (f.sort === "price-desc" ? " selected" : "") + '>Price high to low</option><option value="name"' + (f.sort === "name" ? " selected" : "") + '>Name</option></select>' +
      '<div class="view-toggle"><button class="' + (state.view === "grid" ? "on" : "") + '" data-action="view" data-view="grid" aria-label="Grid view" title="Grid view">▦</button><button class="' + (state.view === "list" ? "on" : "") + '" data-action="view" data-view="list" aria-label="List view" title="List view">☰</button></div>' +
      '</div>';
  }

  function exploreView() {
    var f = state.filter;
    var pool = state.market.nfts;
    var list = sortList(applyFilters(pool, f), f.sort);
    return '<div class="sec-head" style="margin-top:4px"><div><h1 style="margin:0">Explore</h1><p class="muted small" style="margin:4px 0 0">Example NFTs and NFTs minted locally. Prices are in faucet $BEM (test), not real $BEM.</p></div></div>' +
      connectPrompt() +
      '<div class="explore-layout">' + filterSidebar(pool, f, true) +
      '<div>' + exploreBar(list, f, "Search by item or trait") + activeFilterChips(f) +
      (list.length ? (state.view === "list" ? itemsTable(list) : '<div class="nft-grid">' + list.map(nftCard).join("") + '</div>') : '<p class="empty">No NFTs match these filters.</p>') +
      '</div></div>';
  }

  function collectionsView() {
    return '<div class="sec-head" style="margin-top:4px"><div><h1 style="margin:0">Collections</h1><p class="muted small" style="margin:4px 0 0">Five original example collections inspired by the TapeOut ecosystem. Concept artwork, not official TapeOut NFTs.</p></div></div>' +
      rankingTable() +
      '<div class="sec-head"><h2>Browse collections</h2></div>' +
      '<div class="col-grid">' + TCT.collectionCard() + L.COLLECTIONS.map(function (c) {
        var s = collectionMarket(c.id), items = colItems(c.id);
        return '<a class="col-card" href="#/collection/' + c.id + '"><div class="banner">' + items.slice(1, 4).map(function (n) { return img(n); }).join("") + '</div>' +
          '<div class="cc-body">' + img(items[0], "cc-ava") + '<h3>' + esc(c.name) + check() + '</h3><span class="small muted">' + esc(c.theme) + '</span>' +
          '<div class="col-stats-row"><div><small>Floor</small><b>' + bem(s.floor) + '</b></div><div><small>Volume</small><b>' + bem(s.volume) + '</b></div><div><small>Items</small><b>' + s.items + '</b></div></div></div></a>';
      }).join("") + '</div>';
  }

  function collectionView(id) {
    var c = L.findCollection(id);
    if (!c) return '<p class="empty">Collection not found. <a href="#/collections">Back to collections</a></p>';
    var s = collectionMarket(id);
    var items = colItems(id);
    var banner = items.slice(0, 8); while (banner.length < 8 && banner.length) banner = banner.concat(banner);
    var tab = state.colTab;
    var f = state.filter;
    var body;
    if (tab === "activity") {
      var ids = {}; items.forEach(function (n) { ids[n.id] = 1; });
      body = activityTable(state.market.activity.filter(function (a) { return ids[a.nftId]; }));
    } else if (tab === "holders") {
      var owners = {};
      items.forEach(function (n) { owners[n.owner] = owners[n.owner] || { count: 0, listed: 0 }; owners[n.owner].count++; if (n.listed) owners[n.owner].listed++; });
      var rows = Object.keys(owners).map(function (o) { return { o: o, v: owners[o] }; }).sort(function (a, b) { return b.v.count - a.v.count; });
      body = '<div class="rank-wrap table-wrap"><table class="table"><thead><tr><th></th><th>Holder</th><th>Owned</th><th>% of supply</th><th>Listed</th></tr></thead><tbody>' +
        rows.map(function (r, i) { return '<tr' + (me() && r.o === L.userOwner(me()) ? ' class="row-you"' : '') + '><td class="rank-n">' + (i + 1) + '</td><td class="mono">' + esc(who(r.o)) + '</td><td>' + r.v.count + '</td><td>' + (r.v.count / items.length * 100).toFixed(1) + '%</td><td>' + r.v.listed + '</td></tr>'; }).join("") +
        '</tbody></table></div><p class="small muted">Holders are fictional example collectors, shown with masked names.</p>';
    } else {
      var list = sortList(applyFilters(items, Object.assign({}, f, { collection: "all" })), f.sort);
      body = '<div class="explore-layout">' + filterSidebar(items, f, false) + '<div>' + exploreBar(list, f, "Search by item or trait") + activeFilterChips(f) +
        (list.length ? (state.view === "list" ? itemsTable(list) : '<div class="nft-grid">' + list.map(nftCard).join("") + '</div>') : '<p class="empty">No NFTs match these filters.</p>') + '</div></div>';
    }
    function tb(k, label) { return '<button class="' + (tab === k ? "on" : "") + '" data-action="ctab" data-tab="' + k + '">' + label + '</button>'; }
    return '<div class="col-page" data-testid="collection-page"><div class="col-banner"><div class="bg">' + banner.slice(0, 8).map(function (n) { return img(n); }).join("") + '</div></div>' +
      '<div class="col-info"><div class="col-ava">' + img(items[0]) + '</div>' +
      '<div class="col-title"><div><h1>' + esc(c.name) + check() + '</h1><div class="col-sub"><span class="pill pill-example">Example collection</span><span>' + esc(c.theme) + '</span><span>· BNB Chain (concept)</span></div></div>' +
      '<div class="col-stats"><div><small>Floor price</small><b>' + bem(s.floor) + '</b></div><div><small>Top offer</small><b>' + bem(s.topOffer) + '</b></div><div><small>Volume</small><b>' + bem(s.volume) + '</b></div><div><small>Listed</small><b>' + Math.round(s.listedPct * 100) + '%</b></div><div><small>Owners</small><b>' + s.owners + '</b></div><div><small>Items</small><b>' + s.items + '</b></div></div></div>' +
      '<p class="col-desc">' + esc(c.description) + '</p>' +
      '<div class="tabs-line">' + tb("items", "Items") + tb("activity", "Activity") + tb("holders", "Holders") + '</div></div>' +
      '<div class="col-content">' + body + '</div></div>';
  }

  function offersTable(n) {
    if (!n.offers.length) return '<p class="empty">No open offers.</p>';
    var mine = isMine(n);
    var rows = n.offers.slice().sort(function (a, b) { return b.amount - a.amount; }).map(function (o) {
      var fromMe = me() && o.from === L.userOwner(me());
      var actions = "";
      if (mine && state.wallet.connected) actions = '<button class="btn btn-primary btn-sm" data-action="accept-offer" data-id="' + esc(n.id) + '" data-offer="' + esc(o.id) + '" data-testid="accept-offer">Accept</button> <button class="btn btn-ghost btn-sm" data-action="decline-offer" data-id="' + esc(n.id) + '" data-offer="' + esc(o.id) + '">Decline</button>';
      else if (fromMe) actions = '<button class="btn btn-ghost btn-sm" data-action="cancel-offer" data-id="' + esc(n.id) + '" data-offer="' + esc(o.id) + '" data-testid="cancel-offer">Cancel</button>';
      return '<tr data-testid="offer-row"><td class="mono">' + esc(who(o.from)) + (fromMe ? ' <span class="pill pill-you">You</span>' : '') + '</td><td>' + bem(o.amount) + '</td><td class="muted small">' + (o.at ? ago(o.at) : "earlier") + '</td><td style="text-align:right">' + actions + '</td></tr>';
    }).join("");
    return '<div class="table-wrap"><table class="table"><thead><tr><th>From</th><th>Offer</th><th>When</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function nftActions(n) {
    var head = '<div class="bp-head"><small>' + (isMine(n) ? (n.listed ? "Listed for" : "You own this item") : (n.listed ? "Buy for" : "Not listed for sale")) + '</small>' +
      (n.listed ? '<div class="bp-price" data-testid="nft-price">' + bem(n.price) + ' <small>' + TEST + '</small></div>' : (isMine(n) ? '' : '<div class="bp-price" style="font-size:20px"><span class="muted">Make an offer instead</span></div>')) + '</div>';
    if (!state.wallet.connected) return '<div class="buy-panel" data-testid="nft-actions">' + head + '<div class="bp-body">' + connectPrompt("Connect your wallet to buy, list, sell or make offers with faucet $BEM (test).") + '</div></div>';
    var bal = myFaucet();
    var html = '<div class="buy-panel" data-testid="nft-actions">' + head + '<div class="bp-body">';
    if (isMine(n)) {
      html += '<label for="listPrice" style="margin-top:0">' + (n.listed ? "Change price" : "List for sale") + ' (faucet $BEM, test)</label>' +
        '<div class="action-row"><input type="number" id="listPrice" min="0.01" step="0.01" placeholder="e.g. 120" value="' + (n.listed ? n.price : "") + '" />' +
        '<button class="btn btn-primary" data-action="list" data-id="' + esc(n.id) + '" data-testid="list-btn">' + (n.listed ? "Update price" : "List NFT") + '</button>' +
        (n.listed ? '<button class="btn" data-action="unlist" data-id="' + esc(n.id) + '" data-testid="unlist-btn">Unlist</button>' : '') + '</div>' +
        '<p class="small muted">To sell, list it and wait for a simulated collector to buy it, or accept an offer below.</p>';
    } else {
      var hasMine = n.offers.some(function (o) { return o.from === L.userOwner(me()); });
      if (n.listed) html += '<div class="bp-actions single"><button class="btn btn-primary btn-lg btn-block" data-action="buy" data-id="' + esc(n.id) + '" data-testid="buy-btn">Buy now · ' + fmt(n.price) + ' faucet $BEM (test)</button></div>';
      if (!hasMine) html += '<label for="offerAmt">Make an offer (faucet $BEM, test) · held in escrow until accepted, declined or cancelled</label>' +
        '<div class="action-row"><input type="number" id="offerAmt" min="0.01" step="0.01" placeholder="e.g. 60" /><button class="btn btn-lg" data-action="offer" data-id="' + esc(n.id) + '" data-testid="offer-btn">Make offer</button></div>';
      else html += '<p class="small">You have an open offer on this NFT.</p>';
      if (bal < L.MINT_FEE) html += '<p class="small"><a href="#/faucet" class="gold">Claim faucet $BEM (test)</a> if your test balance is low.</p>';
    }
    html += '<p class="small muted" style="margin-bottom:0">Your faucet balance: <b data-testid="actions-faucet">' + fmt(bal) + '</b> ' + TEST + '. Local to this browser; never touches real $BEM.</p>' +
      '<p class="error" id="actionError" hidden></p></div></div>';
    return html;
  }

  function traitShare(n, t) {
    var items = colItems(n.collectionId);
    var c = items.filter(function (x) { return x.traits.some(function (y) { return y.trait === t.trait && y.value === t.value; }); }).length;
    return c + " of " + items.length + " have this";
  }

  function nftView(id) {
    var n = L.findNft(state.market, id);
    if (!n) return '<p class="empty">NFT not found. <a href="#/explore">Back to explore</a></p>';
    var c = L.findCollection(n.collectionId);
    var hist = state.market.activity.filter(function (a) { return a.nftId === n.id; }).slice(0, 12);
    var more = colItems(c.id).filter(function (x) { return x.id !== n.id; }).slice(0, 6);
    return '<div class="item-top"><a href="#/collections">Collections</a><span>›</span><a href="#/collection/' + c.id + '">' + esc(c.name) + '</a><span>›</span><span>' + esc(n.name) + '</span></div>' +
      '<div class="detail"><div class="detail-art">' + img(n) + '<div class="art-bar"><span>' + esc(c.name) + '</span><span>Original concept artwork</span></div></div><div class="detail-info">' +
      '<a class="item-col" href="#/collection/' + c.id + '">' + esc(c.name) + check() + '</a> ' + (n.example ? '<span class="pill pill-example">Example NFT</span>' : '<span class="pill pill-test">Minted locally</span>') + (isMine(n) ? ' <span class="pill pill-you">Owned by you</span>' : '') +
      '<h1 data-testid="nft-title">' + esc(n.name) + '</h1>' +
      '<div class="owner-line"><span>Owned by <b class="mono" data-testid="nft-owner">' + esc(who(n.owner)) + '</b></span><span>' + n.offers.length + ' offer' + (n.offers.length === 1 ? "" : "s") + '</span></div>' +
      '<div class="mini-stats"><div><small>Best offer</small><b>' + bem(topOffer(n)) + '</b></div><div><small>Last sale</small><b>' + bem(lastSale(n.id)) + '</b></div><div><small>Collection floor</small><b>' + bem(L.floorPrice(state.market, c.id)) + '</b></div></div>' +
      nftActions(n) +
      '<details class="acc" open><summary>Traits</summary><div class="acc-body"><div class="traits">' + n.traits.map(function (t) { return '<div class="trait"><small>' + esc(t.trait) + '</small><b>' + esc(t.value) + '</b><span>' + esc(traitShare(n, t)) + '</span></div>'; }).join("") + '</div></div></details>' +
      '<details class="acc" open><summary>Offers</summary><div class="acc-body">' + offersTable(n) + '</div></details>' +
      '<details class="acc" open><summary>Item activity</summary><div class="acc-body">' + (hist.length ? activityTable(hist) : '<p class="empty">No activity yet.</p>') + '</div></details>' +
      '<details class="acc"><summary>Details</summary><div class="acc-body"><dl class="kv"><div><dt>Collection</dt><dd>' + esc(c.name) + '</dd></div><div><dt>Token</dt><dd>#' + esc(String(n.number).padStart(3, "0")) + '</dd></div><div><dt>Network</dt><dd>BNB Chain (concept, not on-chain)</dd></div><div><dt>Currency</dt><dd class="test">' + TEST + '</dd></div></dl></div></details>' +
      '</div></div>' +
      '<div class="more-grid"><div class="sec-head" style="margin-top:0"><h2>More from ' + esc(c.name) + '</h2><a href="#/collection/' + c.id + '">View collection →</a></div><div class="nft-grid">' + more.map(nftCard).join("") + '</div></div>';
  }

  function mintView() {
    var c = L.findCollection(state.mintPick) || L.COLLECTIONS[0];
    var res = state.lastMint && L.findNft(state.market, state.lastMint);
    var html = '<div class="sec-head" style="margin-top:4px"><div><h1 style="margin:0">Mint</h1><p class="muted small" style="margin:4px 0 0">Mint an original NFT into an example collection for <b class="test">' + L.MINT_FEE + ' ' + TEST + '</b>. Minting happens locally in this browser; nothing is written on-chain.</p></div></div>' +
      connectPrompt("Connect your wallet to mint with faucet $BEM (test).");
    if (res) html += '<div class="panel mint-result" data-testid="mint-result">' + img(res) + '<div><span class="pill pill-test">Minted locally</span><h2 style="margin-top:6px">' + esc(res.name) + '</h2><p class="muted">Owner <span class="mono">' + esc(who(res.owner)) + '</span></p>' +
      '<div class="traits">' + res.traits.map(function (t) { return '<div class="trait"><small>' + esc(t.trait) + '</small><b>' + esc(t.value) + '</b></div>'; }).join("") + '</div>' +
      '<div class="action-row"><a class="btn btn-primary" href="#/nft/' + esc(res.id) + '">View &amp; list NFT</a> <a class="btn btn-outline" href="#/profile">My profile</a></div></div></div>';
    html += '<div class="mint-layout"><div class="mint-grid">' + L.COLLECTIONS.map(function (col) {
      var sample = state.market.nfts.find(function (n) { return n.collectionId === col.id; });
      var count = state.market.nfts.filter(function (n) { return n.collectionId === col.id; }).length;
      return '<div class="mint-card' + (col.id === c.id ? " sel" : "") + '" data-testid="mint-card">' + img(sample) + '<div class="body"><span class="nft-col">' + esc(col.theme) + '</span><b>' + esc(col.name) + '</b>' +
        '<span class="small muted">' + count + ' / ' + L.MAX_SUPPLY_PER_COLLECTION + ' concept supply</span>' +
        '<button class="btn ' + (col.id === c.id ? "btn-outline" : "") + '" data-action="mint-pick" data-col="' + col.id + '">' + (col.id === c.id ? "Selected" : "Select") + '</button></div></div>';
    }).join("") + '</div>' +
      '<div class="panel mint-side"><h3 style="margin-top:0">Mint into ' + esc(c.name) + '</h3>' +
      '<dl class="kv"><div><dt>Mint price</dt><dd class="test">' + L.MINT_FEE + ' ' + TEST + '</dd></div><div><dt>Your faucet balance</dt><dd data-testid="mint-balance">' + (me() ? fmt(myFaucet()) + " " + TEST : "Connect wallet") + '</dd></div><div><dt>Network fee</dt><dd>None · local concept mint</dd></div></dl>' +
      '<button class="btn btn-primary btn-lg btn-block" data-action="mint" data-col="' + c.id + '" data-testid="mint-btn"' + (state.wallet.connected ? "" : " disabled") + '>Mint for ' + L.MINT_FEE + ' faucet $BEM (test)</button>' +
      '<p class="error" id="mintError" hidden></p></div></div>';
    return html;
  }

  function cooldownText(addr) {
    var st = L.claimStatus(state.market, addr, Date.now());
    if (st.ready) return "Ready to claim";
    var m = Math.floor(st.waitMs / 60000), s = Math.floor((st.waitMs % 60000) / 1000);
    return "Next claim in " + m + "m " + String(s).padStart(2, "0") + "s";
  }

  function faucetView() {
    var w = me() ? L.walletRecord(state.market, me()) : null;
    var ready = me() ? L.claimStatus(state.market, me(), Date.now()).ready : false;
    return '<h1>Faucet</h1><p class="muted">Claim <b class="test">' + TEST + '</b> to try minting, buying and selling on this concept site.</p>' +
      connectPrompt("Connect your wallet to claim faucet $BEM (test).") +
      '<div class="faucet-hero"><div class="panel"><span class="pill pill-test">Test currency · no value</span>' +
      '<p class="muted" style="margin-bottom:4px">Your faucet balance</p><div class="faucet-amount" data-testid="faucet-balance">' + (me() ? fmt(myFaucet()) : "—") + '</div><p class="test" style="margin-top:0">' + TEST + '</p>' +
      '<button class="btn btn-test btn-lg" data-action="claim" data-testid="claim-btn"' + (state.wallet.connected && ready ? "" : " disabled") + '>Claim ' + L.FAUCET_CLAIM + ' faucet $BEM (test)</button>' +
      '<p class="small muted" id="cooldown" data-testid="cooldown">' + (me() ? esc(cooldownText(me())) : "Connect a wallet to use the faucet.") + '</p>' +
      '<p class="error" id="faucetError" hidden></p>' +
      '<dl class="kv"><div><dt>Claims by this wallet</dt><dd>' + (w ? w.claims : 0) + '</dd></div><div><dt>Mint price</dt><dd>' + L.MINT_FEE + ' ' + TEST + '</dd></div></dl>' +
      '</div><div class="panel"><h3 style="margin-top:0">How the faucet works</h3><ul class="muted">' +
      '<li>Each connected wallet can claim <b>' + L.FAUCET_CLAIM + ' ' + TEST + '</b> once per hour.</li>' +
      '<li>The balance is saved in this browser (localStorage), separately for each wallet address.</li>' +
      '<li>It pays for local mints, buys and offers. Sales and accepted offers add faucet $BEM back to your balance.</li>' +
      '<li>It is <b>not</b> real $BEM, cannot be withdrawn, and never moves on-chain.</li></ul>' +
      '<div class="notice"><b>Real on-chain $BEM</b><p data-testid="faucet-real">' + (state.wallet.connected ? esc(state.wallet.balance || "Reading…") : "Connect a wallet to read your real $BEM balance on BNB Chain.") + '</p><p>Shown for reference only. This site never spends it.</p></div>' +
      '</div></div>';
  }

  function walletPanel() {
    var w = state.wallet;
    if (!w.connected) return connectPrompt();
    var onBsc = String(w.chainId).toLowerCase() === BSC_CHAIN_ID;
    return '<div class="panel" data-testid="wallet-panel"><h3 style="margin-top:0">Main account · wallet <span class="pill pill-main">Read-only</span></h3>' +
      '<dl class="kv"><div><dt>Address</dt><dd class="mono" data-testid="main-address">' + esc(w.address) + '</dd></div>' +
      '<div><dt>Network</dt><dd data-testid="main-network">' + esc(L.chainName(w.chainId)) + (onBsc ? ' <span class="ok">✓ BNB Chain</span>' : '') + '</dd></div>' +
      '<div><dt>Real $BEM (on-chain, BNB Chain)</dt><dd data-testid="main-bem">' + esc(w.balance || "Reading…") + '</dd></div>' +
      '<div><dt>Faucet balance (test, local)</dt><dd class="test">' + fmt(myFaucet()) + ' ' + TEST + '</dd></div></dl>' +
      (onBsc ? '' : '<button class="btn btn-outline" data-action="switch-bsc">Switch to BNB Chain</button> ') +
      '<button class="btn btn-ghost" data-action="disconnect">Disconnect</button>' +
      '<div class="notice small"><b>Live on-chain $BEM buying and selling is not deployed.</b><p>Connecting only shares your address. This site reads your $BEM balance and never asks for a signature, a transaction, a private key or a seed phrase.</p></div></div>';
  }

  function nftMiniRow(n, extra) {
    return '<tr><td><a href="#/nft/' + esc(n.id) + '">' + img(n, "mini") + esc(n.name) + '</a></td><td>' + (n.listed ? fmt(n.price) + " faucet $BEM" : '<span class="muted">Not listed</span>') + '</td><td>' + n.offers.length + '</td>' + (extra || "") + '</tr>';
  }

  function profileView() {
    if (!state.wallet.connected) return '<h1>Profile</h1>' + connectPrompt("Connect your wallet to see your Main account profile, faucet balance and NFTs.");
    var addr = me(), m = state.market;
    var owned = L.ownedBy(m, addr), mineOffers = L.offersBy(m, addr), received = L.offersReceived(m, addr);
    var w = L.walletRecord(m, addr) || { trades: 0, volume: 0 };
    var tab = state.profileTab;
    var body = "";
    if (tab === "owned") {
      body = owned.length ? '<div class="nft-grid" data-testid="owned-grid">' + owned.map(nftCard).join("") + '</div>' : '<p class="empty" data-testid="owned-empty">You do not own any NFTs yet. <a href="#/explore">Buy one</a> or <a href="#/mint">mint one</a> with faucet $BEM (test).</p>';
    } else if (tab === "listed") {
      var listed = owned.filter(function (n) { return n.listed; });
      body = listed.length ? '<div class="table-wrap"><table class="table" data-testid="listed-table"><thead><tr><th>NFT</th><th>Price</th><th>Offers</th></tr></thead><tbody>' + listed.map(function (n) { return nftMiniRow(n); }).join("") + '</tbody></table></div>' : '<p class="empty">None of your NFTs are listed.</p>';
    } else if (tab === "offers-made") {
      body = mineOffers.length ? '<div class="table-wrap"><table class="table" data-testid="offers-made"><thead><tr><th>NFT</th><th>Your offer</th><th></th></tr></thead><tbody>' + mineOffers.map(function (x) {
        return '<tr><td><a href="#/nft/' + esc(x.nft.id) + '">' + img(x.nft, "mini") + esc(x.nft.name) + '</a></td><td>' + fmt(x.offer.amount) + ' ' + TEST + '</td><td><button class="btn btn-ghost btn-sm" data-action="cancel-offer" data-id="' + esc(x.nft.id) + '" data-offer="' + esc(x.offer.id) + '">Cancel</button></td></tr>';
      }).join("") + '</tbody></table></div>' : '<p class="empty">You have no open offers.</p>';
    } else if (tab === "offers-received") {
      body = received.length ? '<div class="table-wrap"><table class="table" data-testid="offers-received"><thead><tr><th>NFT</th><th>From</th><th>Offer</th><th></th></tr></thead><tbody>' + received.map(function (x) {
        return '<tr><td><a href="#/nft/' + esc(x.nft.id) + '">' + img(x.nft, "mini") + esc(x.nft.name) + '</a></td><td class="mono">' + esc(who(x.offer.from)) + '</td><td>' + fmt(x.offer.amount) + ' ' + TEST + '</td><td><button class="btn btn-primary btn-sm" data-action="accept-offer" data-id="' + esc(x.nft.id) + '" data-offer="' + esc(x.offer.id) + '">Accept</button> <button class="btn btn-ghost btn-sm" data-action="decline-offer" data-id="' + esc(x.nft.id) + '" data-offer="' + esc(x.offer.id) + '">Decline</button></td></tr>';
      }).join("") + '</tbody></table></div>' : '<p class="empty">No offers on your NFTs yet.</p>';
    } else {
      var acts = m.activity.filter(function (a) { return a.who === L.userOwner(addr); });
      body = acts.length ? feedList(acts) : '<p class="empty">No activity from this wallet yet.</p>';
    }
    function tb(key, label, count) { return '<button class="chip' + (tab === key ? " active" : "") + '" data-action="ptab" data-tab="' + key + '">' + label + (count != null ? " (" + count + ")" : "") + '</button>'; }
    return '<div class="profile-banner"><div class="bg">' + state.market.nfts.slice(0, 10).map(function (n) { return img(n); }).join("") + '</div></div><div class="profile-head" data-testid="profile"><div class="profile-avatar">' + esc(addr.slice(2, 4).toUpperCase()) + '</div><div><span class="pill pill-main">Main account</span><h1 class="mono">' + esc(L.shortAddress(addr)) + '</h1><span class="muted small">Profile for this wallet on this concept site</span></div></div>' +
      '<div class="stats"><div class="stat"><small>Faucet balance (test, local)</small><b class="test" data-testid="profile-faucet">' + fmt(myFaucet()) + '</b><span>' + TEST + ' · no value</span></div>' +
      '<div class="stat"><small>Real $BEM (on-chain)</small><b data-testid="profile-real" style="color:#a9d0ff">' + esc(state.wallet.balance || "Reading…") + '</b><span>BNB Chain · read-only</span></div>' +
      '<div class="stat"><small>NFTs owned</small><b data-testid="profile-owned">' + owned.length + '</b><span>' + owned.filter(function (n) { return n.listed; }).length + ' listed</span></div>' +
      '<div class="stat"><small>Trades</small><b>' + (w.trades || 0) + '</b><span>' + fmt(w.volume || 0) + ' faucet $BEM volume</span></div></div>' +
      walletPanel() +
      '<div class="tabs">' + tb("owned", "Owned", owned.length) + tb("listed", "Listed") + tb("offers-made", "Offers made", mineOffers.length) + tb("offers-received", "Offers received", received.length) + tb("activity", "My activity") + '</div>' + body +
      '<div class="profile-actions"><a class="btn btn-primary" href="#/explore">Explore</a> <a class="btn btn-test" href="#/faucet">Faucet</a> <a class="btn btn-outline" href="#/mint">Mint</a> <button class="btn btn-ghost" data-action="reset">Reset this wallet\'s local data</button></div>' +
      '<p class="small muted">There is no deposit or withdraw. Faucet $BEM (test) stays in this browser.</p>';
  }

  var EV = { buy: "Sale", sale: "Sale", list: "Listing", reprice: "Price change", unlist: "Unlisted", offer: "Offer", "cancel-offer": "Offer cancelled", "decline-offer": "Offer declined", mint: "Mint", faucet: "Faucet" };
  var EV_ICO = { buy: "⇄", sale: "⇄", list: "◆", reprice: "◆", unlist: "◇", offer: "◎", "cancel-offer": "○", "decline-offer": "○", mint: "✦", faucet: "⇩" };
  function activityTable(list) {
    if (!list.length) return '<p class="empty">No activity yet.</p>';
    return '<div class="rank-wrap table-wrap" data-testid="feed"><table class="table"><thead><tr><th>Event</th><th>Item</th><th>Price</th><th>From</th><th>Time</th></tr></thead><tbody>' + list.map(function (a) {
      var n = a.nftId ? L.findNft(state.market, a.nftId) : null;
      var you = me() && a.who === L.userOwner(me());
      var col = n ? L.findCollection(n.collectionId) : null;
      return '<tr class="' + (you ? "row-you" : "") + '" data-testid="feed-item"><td><span class="ev ev-' + esc(a.type) + '"><span class="ev-ico">' + (EV_ICO[a.type] || "•") + '</span>' + esc(EV[a.type] || a.type) + '</span></td>' +
        '<td>' + (n ? '<a class="col-cell" href="#/nft/' + esc(n.id) + '">' + img(n, "mini") + '<span><span class="nm" style="display:block;font-weight:600">' + esc(n.name) + '</span><span class="small muted">' + esc(col.name) + '</span></span></a>' : '<span class="pill pill-test">Faucet</span>') + (a.example ? ' <span class="pill pill-example">example</span>' : '') + '</td>' +
        '<td>' + (a.amount != null ? bem(a.amount) : '<span class="muted">—</span>') + '</td>' +
        '<td class="mono feed-who">' + esc(who(a.who)) + '</td>' +
        '<td class="muted"><time data-ago="' + esc(a.at) + '">' + ago(a.at) + '</time></td></tr>';
    }).join("") + '</tbody></table></div>';
  }
  function feedList(list) { return activityTable(list); }

  function activityView() {
    var f = state.actFilter;
    var groups = { all: null, sales: ["buy", "sale"], listings: ["list", "reprice", "unlist"], offers: ["offer", "cancel-offer", "decline-offer"], mints: ["mint"], faucet: ["faucet"] };
    var list = state.market.activity.filter(function (a) { return !groups[f] || groups[f].indexOf(a.type) >= 0; }).slice(0, 60);
    var labels = { all: "All", sales: "Sales", listings: "Listings", offers: "Offers", mints: "Mints", faucet: "Faucet" };
    return '<div class="sec-head" style="margin-top:4px"><div><h1 style="margin:0">Activity</h1><p class="muted small" style="margin:4px 0 0">Marketplace activity on this concept site: actions by simulated collectors and by connected wallets. Everything here is local to this browser and priced in faucet $BEM (test). It is not on-chain activity.</p></div></div>' +
      '<div class="act-filters">' + Object.keys(groups).map(function (k) { return '<button class="chip' + (f === k ? " active" : "") + '" data-action="afilter" data-filter="' + k + '">' + labels[k] + '</button>'; }).join("") + '</div>' +
      activityTable(list);
  }

  function howView() {
    return '<section class="how"><h1>How it works</h1><div class="how-grid">' +
      '<article><h3>1. Main account</h3><p>This concept has one account type: the Main account. Connect a browser wallet such as MetaMask or Rabby. The site reads your address, network and real $BEM balance on BNB Chain.</p></article>' +
      '<article><h3>2. Claim the faucet</h3><p>Claim ' + L.FAUCET_CLAIM + ' ' + TEST + ' per hour. It is a local test balance saved in this browser, separate from real $BEM, with no value.</p></article>' +
      '<article><h3>3. Mint, buy, sell</h3><p>Mint an NFT for ' + L.MINT_FEE + ' faucet $BEM (test), buy listed NFTs, list your own, make offers, and accept offers on NFTs you own. Offers are held in escrow until accepted, declined or cancelled.</p></article>' +
      '<article><h3>4. On-chain status</h3><p>Live on-chain $BEM buying and selling is not deployed. All marketplace actions here are local to this browser and use only faucet $BEM (test).</p></article>' +
      '</div><h2>Safety</h2><ul><li>This site never asks for a private key or seed phrase.</li><li>This site never sends or signs a transaction.</li><li>Faucet $BEM (test) is not real $BEM and cannot be withdrawn.</li><li>All collections are original example artwork for this unofficial concept.</li></ul></section>';
  }

  function render() {
    var r = currentRoute();
    var html;
    if (r.name === "home") html = TNX.homeView(me());
    else if (r.name === "collection" && r.arg === "tapecode-test1") html = TCT.collectionView(me());
    else if (r.name === "tapecode") html = TCT.itemView(r.arg, me());
    else if (r.name === "okx-listings") { history.replaceState(null, "", location.pathname + location.search + "#/collection/tapecode-test1/listed"); r = currentRoute(); html = TCT.collectionView(me()); }
    else if (r.name === "activity") html = TACT.activityView(me());
    else if (r.name === "create") html = TNX.createView(me());
    else if (r.name === "profile") html = TNX.profileView(me(), state.wallet);
    else if (r.name === "how") html = TNX.howView();
    else if (["explore", "collections", "mint", "faucet", "nft", "collection"].indexOf(r.name) >= 0) html = '<p class="empty" data-testid="turned-off">This page is turned off. <a href="#/collection/tapecode-test1">Open TapeCode-Test1</a></p>';
    else html = '<p class="empty">Page not found. <a href="#/">Go home</a></p>';
    var keep = {};
    ["tcOfferAmt", "tcListPrice"].forEach(function (id) { var el = document.getElementById(id); if (el) keep[id] = [el.value, el === document.activeElement, el.selectionStart, el.selectionEnd]; });
    $("#app").innerHTML = html;
    Object.keys(keep).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.value = keep[id][0];
      if (keep[id][1]) { el.focus(); try { el.setSelectionRange(keep[id][2], keep[id][3]); } catch (x) {} }
    });
    if (window.TNMUSDT && TNMUSDT.apply) TNMUSDT.apply();
    renderHeader();
    var nav = r.name === "home" ? "home" : (r.name === "collection" || r.name === "tapecode" ? "explore" : r.name);
    document.querySelectorAll(".nav-btn").forEach(function (b) { b.classList.toggle("active", b.dataset.nav === nav); });
  }

  function showErr(sel, msg) { var e = $(sel); if (e) { e.textContent = msg; e.hidden = false; } else toast(msg); }
  function apply(res, okMsg, errSel) {
    if (!res.ok) { showErr(errSel, res.error); return false; }
    state.market = res.state; saveMarket(); render(); toast(okMsg); return true;
  }

  // ---------- Wallet (read-only) ----------
  var BEM_TOKEN_BSC = "0x5ce033B2bFCa3Af30b3e8C8457DeaF776A8b695a";
  var BSC_CHAIN_ID = "0x38";
  var BSC_RPCS = ["https://bsc-dataseed.bnbchain.org", "https://bsc-dataseed1.binance.org"];

  function connectWallet() {
    var eth = window.ethereum;
    if (!eth || !eth.request) { state.wallet.error = "No browser wallet detected. Install MetaMask or Rabby, then reload."; render(); toast(state.wallet.error); return; }
    state.wallet.error = null;
    eth.request({ method: "eth_requestAccounts" }).then(function (accts) {
      if (!accts || !accts.length || !L.isAddress(accts[0])) throw new Error("No account was shared.");
      state.wallet.connected = true; state.wallet.address = accts[0];
      try { localStorage.removeItem("tnm.disconnected"); } catch (x) {}
      return eth.request({ method: "eth_chainId" });
    }).then(function (cid) {
      state.wallet.chainId = cid;
      render();
      return readBem();
    }).then(render).catch(function (e) {
      state.wallet.error = e && e.code === 4001 ? "Connection request was rejected in the wallet." : ((e && e.message) || "Could not connect wallet.");
      render();
    });
  }

  // Read-only balanceOf on the BEM token (BNB Chain, 8 decimals). Never a transaction.
  function readBem() {
    var w = state.wallet;
    w.balance = null;
    if (!w.connected) return Promise.resolve();
    var data = "0x70a08231" + w.address.slice(2).toLowerCase().padStart(64, "0");
    var onBsc = String(w.chainId).toLowerCase() === BSC_CHAIN_ID;
    var p;
    if (onBsc && window.ethereum) {
      p = window.ethereum.request({ method: "eth_call", params: [{ to: BEM_TOKEN_BSC, data: data }, "latest"] });
    } else {
      // Wallet is on another network: read BNB Chain through a public read-only RPC.
      p = fetch(BSC_RPCS[0], { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: BEM_TOKEN_BSC, data: data }, "latest"] }) })
        .then(function (r) { return r.json(); }).then(function (j) { if (!j || typeof j.result !== "string") throw new Error("rpc"); return j.result; });
    }
    return p.then(function (hex) { w.balance = L.formatBemUnits(hex) + " $BEM"; })
      .catch(function () { w.balance = "Could not read $BEM balance"; });
  }

  function switchChain() {
    var eth = window.ethereum;
    if (!eth) return;
    eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: BSC_CHAIN_ID }] }).then(function () {
      return eth.request({ method: "eth_chainId" });
    }).then(function (cid) { state.wallet.chainId = cid; return readBem(); }).then(render).catch(function (e) {
      toast(e && e.code === 4001 ? "Network switch was rejected." : "Could not switch to BNB Chain. Add BNB Chain in your wallet.");
    });
  }

  function hookProvider() {
    var eth = window.ethereum;
    if (!eth || !eth.on || eth.__tnmHooked) return;
    eth.__tnmHooked = true;
    eth.on("accountsChanged", function (accts) {
      if (!accts || !accts.length) { state.wallet = { connected: false, address: null, chainId: null, balance: null, error: null }; }
      else if (L.isAddress(accts[0])) { state.wallet.connected = true; state.wallet.address = accts[0]; }
      state.lastMint = null;
      readBem().then(render);
    });
    eth.on("chainChanged", function (cid) { state.wallet.chainId = cid; readBem().then(render); });
  }

  function disconnect() {
    try { localStorage.setItem("tnm.disconnected", "1"); } catch (x) {}
    state.wallet = { connected: false, address: null, chainId: null, balance: null, error: null };
    state.lastMint = null;
    render(); toast("Wallet disconnected from this site.");
  }

  // ---------- Events ----------
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-action]");
    if (!el) return;
    var act = el.dataset.action, id = el.dataset.id;
    if (act.indexOf("tc-") === 0 && TCT.handleAction(act, el)) return;
    if (window.TACT && TACT.handleAction(act, el, me())) return;
    if (TNX.handleAction(act, el, me())) return;
    if (["claim", "mint", "buy", "list", "unlist", "offer", "cancel-offer", "accept-offer", "decline-offer", "reset", "reset-confirm"].indexOf(act) >= 0) return;
    if (act === "connect") connectWallet();
    else if (act === "disconnect") disconnect();
    else if (act === "switch-bsc") switchChain();
    else if (act === "close-modal") closeModal();
    else if (act === "fcol") { state.filter.collection = el.dataset.col; render(); }
    else if (act === "fstatus") { state.filter.status = el.dataset.status; render(); }
    else if (act === "ftrait") { var tk = el.dataset.trait; if (state.filter.traits[tk]) delete state.filter.traits[tk]; else state.filter.traits[tk] = true; render(); }
    else if (act === "apply-price") { state.filter.min = $("#pmin").value; state.filter.max = $("#pmax").value; render(); }
    else if (act === "clear-price") { state.filter.min = ""; state.filter.max = ""; render(); }
    else if (act === "clear-filters") { state.filter = { collection: "all", status: "all", q: "", sort: state.filter.sort, min: "", max: "", traits: {} }; render(); }
    else if (act === "toggle-filters") { state.filtersOpen = !state.filtersOpen; render(); }
    else if (act === "view") { state.view = el.dataset.view; render(); }
    else if (act === "ctab") { state.colTab = el.dataset.tab; render(); }
    else if (act === "afilter") { state.actFilter = el.dataset.filter; render(); }
    else if (act === "hero") { state.heroIdx = Number(el.dataset.idx) || 0; render(); }
    else if (act === "ptab") { state.profileTab = el.dataset.tab; render(); }
    else if (act === "mint-pick") { state.mintPick = el.dataset.col; render(); }
    else if (act === "claim") {
      var r = L.claimFaucet(state.market, me(), Date.now());
      apply(r, "Claimed " + L.FAUCET_CLAIM + " " + TEST + ".", "#faucetError");
    }
    else if (act === "mint") {
      var rm = L.mintNft(state.market, me(), el.dataset.col, Date.now());
      if (!rm.ok) { showErr("#mintError", rm.error); return; }
      state.market = rm.state; state.lastMint = rm.nft.id; saveMarket(); render(); window.scrollTo(0, 0);
      toast("Minted " + rm.nft.name + " for " + L.MINT_FEE + " " + TEST + ".");
    }
    else if (act === "buy") {
      var n = L.findNft(state.market, id);
      var rb = L.buyNft(state.market, me(), id, Date.now());
      apply(rb, "Bought " + (n ? n.name : "NFT") + " for " + (n ? fmt(n.price) : "") + " " + TEST + ".", "#actionError");
    }
    else if (act === "list") {
      var rl = L.listNft(state.market, me(), id, $("#listPrice").value, Date.now());
      apply(rl, "Listed for " + fmt(rl.price) + " " + TEST + ".", "#actionError");
    }
    else if (act === "unlist") apply(L.unlistNft(state.market, me(), id, Date.now()), "NFT unlisted.", "#actionError");
    else if (act === "offer") {
      var ro = L.makeOffer(state.market, me(), id, $("#offerAmt").value, Date.now());
      apply(ro, "Offer of " + fmt(ro.amount) + " " + TEST + " placed and held in escrow.", "#actionError");
    }
    else if (act === "cancel-offer") apply(L.cancelOffer(state.market, me(), id, el.dataset.offer, Date.now()), "Offer cancelled and refunded.", "#actionError");
    else if (act === "accept-offer") {
      var ra = L.acceptOffer(state.market, me(), id, el.dataset.offer, Date.now());
      apply(ra, "Offer accepted. You received " + fmt(ra.amount) + " " + TEST + ".", "#actionError");
    }
    else if (act === "decline-offer") apply(L.declineOffer(state.market, me(), id, el.dataset.offer, Date.now()), "Offer declined.", "#actionError");
    else if (act === "reset") {
      openModal('<h2 id="modalTitle">Reset this wallet\'s local data?</h2><p>This clears the faucet $BEM (test) balance, locally minted NFTs, offers and activity for <span class="mono">' + esc(L.shortAddress(me())) + '</span> in this browser. Real on-chain $BEM is not affected.</p><button class="btn btn-danger" data-action="reset-confirm" data-testid="reset-confirm">Reset</button> <button class="btn btn-ghost" data-action="close-modal">Cancel</button>');
    }
    else if (act === "reset-confirm") { state.market = L.resetWallet(state.market, me()); state.lastMint = null; saveMarket(); closeModal(); render(); toast("Local faucet data reset for this wallet."); }
  });

  document.addEventListener("input", function (e) {
    if (TCT.handleInput(e)) return;
    if (TNX.handleInput(e)) return;
    if (window.TACT && TACT.handleInput(e)) return;
    if (e.target.id === "pmin" || e.target.id === "pmax") return;
    if (e.target.id === "globalQ") return;
    if (e.target.id === "q") { state.filter.q = e.target.value; var pos = e.target.selectionStart; render(); var q = $("#q"); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (x) {} } }
  });
  document.addEventListener("change", function (e) {
    if (e.target.id === "status") { state.filter.status = e.target.value; render(); }
    if (e.target.id === "sort") { state.filter.sort = e.target.value; render(); }
  });

  window.addEventListener("hashchange", function () { state.colTab = "items"; render(); window.scrollTo(0, 0); });
  var gs = $("#globalSearch"); if (gs) gs.addEventListener("submit", function (e) { e.preventDefault(); var v = ($("#globalQ").value || "").trim().replace(/^#/, ""); if (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 10000) location.hash = "#/tapecode/" + Number(v); else location.hash = "#/collection/tapecode-test1"; });
  setInterval(function () { if (currentRoute().name === "home" && $("#modalBackdrop").hidden) { state.heroIdx = (state.heroIdx + 1) % L.COLLECTIONS.length; render(); } }, 8000);

  // Simulated collectors act on the local example market every ~9 seconds.
  setInterval(function () {
    var r = L.botTick(state.market, Date.now());
    if (!r.changed) return;
    state.market = r.state; saveMarket();
    var route = currentRoute().name;
    if (route === "nft" && ($("#listPrice") === document.activeElement || $("#offerAmt") === document.activeElement)) return;
    if ($("#modalBackdrop").hidden === false) return;
    render();
  }, 9000);
  setInterval(function () {
    document.querySelectorAll("[data-ago]").forEach(function (el) { el.textContent = ago(el.dataset.ago); });
    var cd = $("#cooldown"); if (cd && me()) cd.textContent = cooldownText(me());
  }, 1000);

  // Restore a wallet that already shared its address with this site (read-only, no prompt).
  function restoreWallet() {
    var eth = window.ethereum;
    if (!eth || !eth.request) return;
    eth.request({ method: "eth_accounts" }).then(function (accts) {
      if (!accts || !accts.length || !L.isAddress(accts[0])) return;
      try { if (localStorage.getItem("tnm.disconnected") === "1") return; } catch (x) {}
      state.wallet.connected = true; state.wallet.address = accts[0];
      return eth.request({ method: "eth_chainId" }).then(function (cid) { state.wallet.chainId = cid; render(); return readBem(); }).then(render);
    }).catch(function () {});
  }

  window.__tnmRender = function () { render(); };
  TCT.setRenderer(function () {
    var n = currentRoute().name;
    var a = document.activeElement;
    if (a && (a.tagName === "INPUT") && a.id !== "tcQ" && a.id !== "globalQ" && a.id !== "okxQ" && a.id !== "tcListPrice" && a.id !== "tcOfferAmt") return;
    if (!$("#modalBackdrop").hidden) return;
    render();
  });
  hookProvider();
  render();
  restoreWallet();
})();
