(function () {
  "use strict";
  var L = window.TNM, Art = window.TNMArt;
  var STORE_MARKET = "tnm.market.v1";

  var state = {
    market: loadMarket(),
    wallet: { connected: false, address: null, chainId: null, balance: null, error: null },
    filter: { collection: "all", status: "all", q: "", sort: "newest" },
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
      a.innerHTML = '<span class="pill pill-main">Main account</span><button class="btn btn-primary" data-action="connect" data-testid="header-connect"' + (window.ethereum ? "" : "") + '>Connect wallet</button>';
    } else {
      a.innerHTML =
        '<span class="bal bal-test" title="Local test balance, no value"><small>Faucet · test</small><span data-testid="header-faucet">' + fmt(myFaucet()) + ' faucet $BEM</span></span>' +
        '<span class="bal bal-real" title="Real on-chain $BEM on BNB Chain (read-only)"><small>Real $BEM · on-chain</small><span data-testid="header-real">' + esc(state.wallet.balance || "…") + '</span></span>' +
        '<a class="btn btn-outline mono" href="#/profile" data-testid="header-address">' + esc(L.shortAddress(state.wallet.address)) + '</a>' +
        '<button class="btn btn-ghost btn-sm" data-action="disconnect">Disconnect</button>';
    }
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

  function nftCard(n) {
    var col = L.findCollection(n.collectionId);
    return '<article class="nft-card" data-testid="nft-card" data-id="' + esc(n.id) + '">' +
      '<a class="thumb" href="#/nft/' + esc(n.id) + '">' + img(n) + '</a>' +
      '<div class="body"><span class="nft-col">' + esc(col.name) + '</span>' +
      '<a class="nft-name" href="#/nft/' + esc(n.id) + '">' + esc(n.name) + '</a>' +
      '<span class="nft-owner">Owner ' + esc(who(n.owner)) + (isMine(n) ? ' <span class="pill pill-you">Yours</span>' : '') + '</span>' +
      '<div class="nft-meta"><div>' + (n.listed ? '<small>Price</small><span class="price">' + fmt(n.price) + ' <small>faucet $BEM</small></span>' : '<small>Status</small><span class="muted">Not listed</span>') + '</div>' +
      (n.listed ? '<span class="pill pill-listed">Listed</span>' : '') + '</div></div></article>';
  }

  function homeView() {
    var m = state.market;
    var picks = ["sigils-1", "reels-3", "nodes-2", "wafers-4", "agents-5", "sigils-6"].map(function (id) { return L.findNft(m, id); }).filter(Boolean);
    var listed = m.nfts.filter(function (n) { return n.listed; }).length;
    return '<section class="hero"><div>' +
      '<span class="eyebrow">Unofficial concept · TapeOut ecosystem</span>' +
      '<h1>Collect TapeOut art, priced in <span class="gold">$BEM</span></h1>' +
      '<p class="lead">A concept NFT marketplace for TapeOut, TapeCode, DeWEB, Fab X and TapeTape. Connect your wallet as the Main account, claim <b class="test">faucet $BEM (test)</b>, and mint, buy, sell and trade offers on original example NFTs.</p>' +
      '<div class="hero-actions"><a class="btn btn-primary btn-lg" href="#/explore">Explore NFTs</a><a class="btn btn-outline btn-lg" href="#/faucet">Open faucet</a>' +
      (state.wallet.connected ? '' : '<button class="btn btn-lg" data-action="connect" data-testid="hero-connect">Connect wallet</button>') + '</div>' +
      '<p class="fine">Main account only. Faucet $BEM (test) is a local test balance with no value and is kept separately from your real on-chain $BEM. Mint, buy and sell here are not on-chain.</p>' +
      '</div><div class="hero-art">' + picks.map(function (n) { return img(n); }).join("") + '</div></section>' +
      connectPrompt() +
      '<div class="stats"><div class="stat"><small>Example collections</small><b>' + L.COLLECTIONS.length + '</b><span>original circuit artwork</span></div>' +
      '<div class="stat"><small>NFTs</small><b data-testid="stat-nfts">' + m.nfts.length + '</b><span>example + locally minted</span></div>' +
      '<div class="stat"><small>Listed now</small><b>' + listed + '</b><span>priced in faucet $BEM (test)</span></div>' +
      '<div class="stat"><small>Faucet claim</small><b>' + L.FAUCET_CLAIM + '</b><span>faucet $BEM (test) per hour</span></div></div>' +
      '<h2>Collections</h2>' + collectionsGrid() +
      '<h2>Recently listed</h2><div class="nft-grid">' + m.nfts.filter(function (n) { return n.listed; }).slice(0, 8).map(nftCard).join("") + '</div>';
  }

  function collectionsGrid() {
    return '<div class="col-grid">' + L.COLLECTIONS.map(function (c) {
      var st = L.collectionStats(state.market, c.id);
      var items = state.market.nfts.filter(function (n) { return n.collectionId === c.id; }).slice(0, 3);
      return '<a class="col-card" href="#/collection/' + c.id + '" data-testid="collection-card"><div class="col-strip">' + items.map(function (n) { return img(n); }).join("") + '</div>' +
        '<div class="col-body"><span class="nft-col">' + esc(c.theme) + '</span><h3>' + esc(c.name) + '</h3><p class="small muted" style="margin:0">' + esc(c.description) + '</p>' +
        '<div class="col-stats"><span>Items <b>' + st.items + '</b></span><span>Floor <b>' + (st.floor == null ? "—" : fmt(st.floor) + " faucet $BEM") + '</b></span><span>Owners <b>' + st.owners + '</b></span></div></div></a>';
    }).join("") + '</div>';
  }

  function exploreView() {
    var f = state.filter;
    var list = state.market.nfts.filter(function (n) {
      if (f.collection !== "all" && n.collectionId !== f.collection) return false;
      if (f.status === "listed" && !n.listed) return false;
      if (f.status === "mine" && !isMine(n)) return false;
      if (f.q && (n.name + " " + L.findCollection(n.collectionId).name).toLowerCase().indexOf(f.q.toLowerCase()) < 0) return false;
      return true;
    });
    list = list.slice().sort(function (a, b) {
      if (f.sort === "price-asc") return (a.listed ? a.price : Infinity) - (b.listed ? b.price : Infinity);
      if (f.sort === "price-desc") return (b.listed ? b.price : -1) - (a.listed ? a.price : -1);
      if (f.sort === "name") return a.name.localeCompare(b.name);
      return state.market.nfts.indexOf(b) - state.market.nfts.indexOf(a);
    });
    return '<h1>Explore</h1><p class="muted">Example NFTs and NFTs minted locally with faucet $BEM (test). Prices are in faucet $BEM (test), not real $BEM.</p>' +
      connectPrompt() +
      '<div class="toolbar"><div class="chips"><button class="chip' + (f.collection === "all" ? " active" : "") + '" data-action="fcol" data-col="all">All</button>' +
      L.COLLECTIONS.map(function (c) { return '<button class="chip' + (f.collection === c.id ? " active" : "") + '" data-action="fcol" data-col="' + c.id + '">' + esc(c.name) + '</button>'; }).join("") +
      '</div><div class="tools"><input type="search" id="q" placeholder="Search NFTs" value="' + esc(f.q) + '" aria-label="Search NFTs" />' +
      '<select id="status" aria-label="Status"><option value="all"' + (f.status === "all" ? " selected" : "") + '>All items</option><option value="listed"' + (f.status === "listed" ? " selected" : "") + '>Listed only</option>' + (me() ? '<option value="mine"' + (f.status === "mine" ? " selected" : "") + '>Owned by me</option>' : '') + '</select>' +
      '<select id="sort" aria-label="Sort"><option value="newest"' + (f.sort === "newest" ? " selected" : "") + '>Newest</option><option value="price-asc"' + (f.sort === "price-asc" ? " selected" : "") + '>Price: low to high</option><option value="price-desc"' + (f.sort === "price-desc" ? " selected" : "") + '>Price: high to low</option><option value="name"' + (f.sort === "name" ? " selected" : "") + '>Name</option></select></div></div>' +
      '<p class="small muted" data-testid="explore-count">' + list.length + ' items</p>' +
      (list.length ? '<div class="nft-grid">' + list.map(nftCard).join("") + '</div>' : '<p class="empty">No NFTs match these filters.</p>');
  }

  function collectionsView() {
    return '<h1>Collections</h1><p class="muted">Five original example collections inspired by the TapeOut ecosystem. These are concept artworks, not official TapeOut NFTs.</p>' + collectionsGrid();
  }

  function collectionView(id) {
    var c = L.findCollection(id);
    if (!c) return '<p class="empty">Collection not found. <a href="#/collections">Back to collections</a></p>';
    var st = L.collectionStats(state.market, id);
    var items = state.market.nfts.filter(function (n) { return n.collectionId === id; });
    return '<a class="back" href="#/collections">← Collections</a>' +
      '<div class="col-head"><div class="bg">' + items.slice(0, 6).map(function (n) { return img(n); }).join("") + '</div>' +
      '<div class="fg"><span class="eyebrow">' + esc(c.theme) + ' · example collection</span><h1>' + esc(c.name) + '</h1><p class="muted" style="max-width:640px">' + esc(c.description) + '</p>' +
      '<div class="col-stats"><span>Items <b>' + st.items + '</b></span><span>Listed <b>' + st.listed + '</b></span><span>Floor <b>' + (st.floor == null ? "—" : fmt(st.floor) + " faucet $BEM (test)") + '</b></span><span>Owners <b>' + st.owners + '</b></span></div></div></div>' +
      '<div class="nft-grid">' + items.map(nftCard).join("") + '</div>';
  }

  function offersTable(n) {
    if (!n.offers.length) return '<p class="empty">No open offers.</p>';
    var mine = isMine(n);
    var rows = n.offers.slice().sort(function (a, b) { return b.amount - a.amount; }).map(function (o) {
      var fromMe = me() && o.from === L.userOwner(me());
      var actions = "";
      if (mine && state.wallet.connected) actions = '<button class="btn btn-primary btn-sm" data-action="accept-offer" data-id="' + esc(n.id) + '" data-offer="' + esc(o.id) + '" data-testid="accept-offer">Accept</button> <button class="btn btn-ghost btn-sm" data-action="decline-offer" data-id="' + esc(n.id) + '" data-offer="' + esc(o.id) + '">Decline</button>';
      else if (fromMe) actions = '<button class="btn btn-ghost btn-sm" data-action="cancel-offer" data-id="' + esc(n.id) + '" data-offer="' + esc(o.id) + '" data-testid="cancel-offer">Cancel</button>';
      return '<tr data-testid="offer-row"><td class="mono">' + esc(who(o.from)) + '</td><td>' + fmt(o.amount) + ' ' + TEST + '</td><td class="muted small">' + (o.at ? ago(o.at) : "earlier") + '</td><td>' + actions + '</td></tr>';
    }).join("");
    return '<div class="table-wrap"><table class="table"><thead><tr><th>From</th><th>Offer</th><th>When</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function nftActions(n) {
    if (!state.wallet.connected) return connectPrompt("Connect your wallet to buy, list, sell or make offers with faucet $BEM (test).");
    var bal = myFaucet();
    var html = '<div class="action-box" data-testid="nft-actions"><h3>Trade with <span class="test">' + TEST + '</span></h3>' +
      '<p class="small muted">Your faucet balance: <b data-testid="actions-faucet">' + fmt(bal) + '</b> ' + TEST + '. These actions are local to this browser and never touch real $BEM.</p>';
    if (isMine(n)) {
      html += '<label for="listPrice">' + (n.listed ? "Change price" : "List for sale") + ' (faucet $BEM, test)</label>' +
        '<div class="action-row"><input type="number" id="listPrice" min="0.01" step="0.01" placeholder="e.g. 120" value="' + (n.listed ? n.price : "") + '" />' +
        '<button class="btn btn-primary" data-action="list" data-id="' + esc(n.id) + '" data-testid="list-btn">' + (n.listed ? "Update price" : "List NFT") + '</button>' +
        (n.listed ? '<button class="btn btn-ghost" data-action="unlist" data-id="' + esc(n.id) + '" data-testid="unlist-btn">Unlist</button>' : '') + '</div>' +
        '<p class="small muted">To sell, list it and wait for a simulated collector to buy it, or accept an offer below.</p>';
    } else {
      if (n.listed) html += '<div class="action-row"><button class="btn btn-primary btn-lg" data-action="buy" data-id="' + esc(n.id) + '" data-testid="buy-btn">Buy for ' + fmt(n.price) + ' faucet $BEM (test)</button></div>';
      var hasMine = n.offers.some(function (o) { return o.from === L.userOwner(me()); });
      if (!hasMine) html += '<label for="offerAmt">Make an offer (faucet $BEM, test) · held in escrow until accepted, declined or cancelled</label>' +
        '<div class="action-row"><input type="number" id="offerAmt" min="0.01" step="0.01" placeholder="e.g. 60" /><button class="btn btn-test" data-action="offer" data-id="' + esc(n.id) + '" data-testid="offer-btn">Make offer</button></div>';
      else html += '<p class="small">You have an open offer on this NFT.</p>';
      if (bal < L.MINT_FEE) html += '<p class="small"><a href="#/faucet">Claim faucet $BEM (test)</a> if your test balance is low.</p>';
    }
    html += '<p class="error" id="actionError" hidden></p></div>';
    return html;
  }

  function nftView(id) {
    var n = L.findNft(state.market, id);
    if (!n) return '<p class="empty">NFT not found. <a href="#/explore">Back to explore</a></p>';
    var c = L.findCollection(n.collectionId);
    var hist = state.market.activity.filter(function (a) { return a.nftId === n.id; }).slice(0, 10);
    return '<a class="back" href="#/collection/' + c.id + '">← ' + esc(c.name) + '</a>' +
      '<div class="detail"><div class="detail-art">' + img(n) + '</div><div class="detail-info">' +
      '<a class="nft-col" href="#/collection/' + c.id + '">' + esc(c.name) + '</a> ' + (n.example ? '<span class="pill pill-example">Example NFT</span>' : '<span class="pill pill-test">Minted locally</span>') + (isMine(n) ? ' <span class="pill pill-you">Owned by you</span>' : '') +
      '<h1 data-testid="nft-title">' + esc(n.name) + '</h1>' +
      '<p class="muted">Owner <span class="mono" data-testid="nft-owner">' + esc(who(n.owner)) + '</span></p>' +
      (n.listed ? '<div><small class="muted">Current price</small><div class="big-price" data-testid="nft-price">' + fmt(n.price) + ' <small>' + TEST + '</small></div></div>' : '<p class="muted">Not listed for sale.</p>') +
      nftActions(n) +
      '<h2>Traits</h2><div class="traits">' + n.traits.map(function (t) { return '<div class="trait"><small>' + esc(t.trait) + '</small><b>' + esc(t.value) + '</b></div>'; }).join("") + '</div>' +
      '<h2>Offers</h2>' + offersTable(n) +
      '<h2>Item activity</h2>' + (hist.length ? feedList(hist) : '<p class="empty">No activity yet.</p>') +
      '</div></div>';
  }

  function mintView() {
    var c = L.findCollection(state.mintPick) || L.COLLECTIONS[0];
    var res = state.lastMint && L.findNft(state.market, state.lastMint);
    var html = '<h1>Mint</h1><p class="muted">Mint an original NFT into an example collection for <b class="test">' + L.MINT_FEE + ' ' + TEST + '</b>. Minting happens locally in this browser; nothing is written on-chain.</p>' +
      connectPrompt("Connect your wallet to mint with faucet $BEM (test).");
    if (res) html += '<div class="panel mint-result" data-testid="mint-result">' + img(res) + '<div><span class="pill pill-test">Minted locally</span><h2 style="margin-top:6px">' + esc(res.name) + '</h2><p class="muted">Owner <span class="mono">' + esc(who(res.owner)) + '</span></p>' +
      '<div class="traits">' + res.traits.map(function (t) { return '<div class="trait"><small>' + esc(t.trait) + '</small><b>' + esc(t.value) + '</b></div>'; }).join("") + '</div>' +
      '<a class="btn btn-primary" href="#/nft/' + esc(res.id) + '">View &amp; list NFT</a> <a class="btn btn-outline" href="#/profile">My profile</a></div></div>';
    html += '<div class="mint-grid">' + L.COLLECTIONS.map(function (col) {
      var sample = state.market.nfts.find(function (n) { return n.collectionId === col.id; });
      var count = state.market.nfts.filter(function (n) { return n.collectionId === col.id; }).length;
      return '<div class="mint-card' + (col.id === c.id ? " sel" : "") + '" data-testid="mint-card">' + img(sample) + '<div class="body"><span class="nft-col">' + esc(col.theme) + '</span><b>' + esc(col.name) + '</b>' +
        '<span class="small muted">' + count + ' / ' + L.MAX_SUPPLY_PER_COLLECTION + ' concept supply</span>' +
        '<button class="btn ' + (col.id === c.id ? "btn-outline" : "") + '" data-action="mint-pick" data-col="' + col.id + '">' + (col.id === c.id ? "Selected" : "Select") + '</button></div></div>';
    }).join("") + '</div>' +
      '<div class="panel" style="margin-top:20px"><h3 style="margin-top:0">Mint into ' + esc(c.name) + '</h3>' +
      '<dl class="kv"><div><dt>Mint price</dt><dd class="test">' + L.MINT_FEE + ' ' + TEST + '</dd></div><div><dt>Your faucet balance</dt><dd data-testid="mint-balance">' + (me() ? fmt(myFaucet()) + " " + TEST : "Connect wallet") + '</dd></div><div><dt>Network fee</dt><dd>None · local concept mint</dd></div></dl>' +
      '<button class="btn btn-test btn-lg" data-action="mint" data-col="' + c.id + '" data-testid="mint-btn"' + (state.wallet.connected ? "" : " disabled") + '>Mint for ' + L.MINT_FEE + ' faucet $BEM (test)</button>' +
      '<p class="error" id="mintError" hidden></p></div>';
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
    return '<div class="profile-head" data-testid="profile"><div class="profile-avatar">' + esc(addr.slice(2, 4).toUpperCase()) + '</div><div><span class="pill pill-main">Main account</span><h1 class="mono">' + esc(L.shortAddress(addr)) + '</h1><span class="muted small">Profile for this wallet on this concept site</span></div></div>' +
      '<div class="stats"><div class="stat"><small>Faucet balance (test, local)</small><b class="test" data-testid="profile-faucet">' + fmt(myFaucet()) + '</b><span>' + TEST + ' · no value</span></div>' +
      '<div class="stat"><small>Real $BEM (on-chain)</small><b data-testid="profile-real" style="color:#a9d0ff">' + esc(state.wallet.balance || "Reading…") + '</b><span>BNB Chain · read-only</span></div>' +
      '<div class="stat"><small>NFTs owned</small><b data-testid="profile-owned">' + owned.length + '</b><span>' + owned.filter(function (n) { return n.listed; }).length + ' listed</span></div>' +
      '<div class="stat"><small>Trades</small><b>' + (w.trades || 0) + '</b><span>' + fmt(w.volume || 0) + ' faucet $BEM volume</span></div></div>' +
      walletPanel() +
      '<div class="tabs">' + tb("owned", "Owned", owned.length) + tb("listed", "Listed") + tb("offers-made", "Offers made", mineOffers.length) + tb("offers-received", "Offers received", received.length) + tb("activity", "My activity") + '</div>' + body +
      '<div class="profile-actions"><a class="btn btn-primary" href="#/explore">Explore</a> <a class="btn btn-test" href="#/faucet">Faucet</a> <a class="btn btn-outline" href="#/mint">Mint</a> <button class="btn btn-ghost" data-action="reset">Reset this wallet\'s local data</button></div>' +
      '<p class="small muted">There is no deposit or withdraw. Faucet $BEM (test) stays in this browser.</p>';
  }

  var EV = { buy: "bought", sale: "sold", list: "listed", reprice: "changed price of", unlist: "unlisted", offer: "offered on", "cancel-offer": "cancelled offer on", "decline-offer": "declined offer on", mint: "minted", faucet: "claimed faucet" };
  function feedList(list, newestId) {
    return '<ul class="feed" data-testid="feed">' + list.map(function (a) {
      var n = a.nftId ? L.findNft(state.market, a.nftId) : null;
      var you = me() && a.who === L.userOwner(me());
      return '<li class="feed-item' + (you ? " feed-you" : "") + (a.id === newestId ? " feed-new" : "") + '" data-testid="feed-item">' + (n ? '<a href="#/nft/' + esc(n.id) + '">' + img(n) + '</a>' : '<span class="pill pill-test">Faucet</span>') +
        '<span class="feed-who">' + esc(who(a.who)) + '</span>' +
        '<span><span class="ev ev-' + esc(a.type) + '">' + esc(EV[a.type] || a.type) + '</span> ' + (n ? '<a href="#/nft/' + esc(n.id) + '">' + esc(n.name) + '</a>' : L.FAUCET_CLAIM + " " + TEST) + (a.amount != null && a.type !== "faucet" ? ' · ' + fmt(a.amount) + ' faucet $BEM' : '') + (a.example ? ' <span class="pill pill-example">example</span>' : '') + '</span>' +
        '<time class="feed-time" data-ago="' + esc(a.at) + '">' + ago(a.at) + '</time></li>';
    }).join("") + '</ul>';
  }

  function activityView() {
    return '<h1>Activity</h1><p class="muted">Marketplace activity on this concept site: actions by simulated collectors and by connected wallets. Everything here is local to this browser and priced in faucet $BEM (test). It is not on-chain activity.</p>' +
      feedList(state.market.activity.slice(0, 40));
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
    if (r.name === "home") html = homeView();
    else if (r.name === "explore") html = exploreView();
    else if (r.name === "collections") html = collectionsView();
    else if (r.name === "collection") html = collectionView(r.arg);
    else if (r.name === "nft") html = nftView(r.arg);
    else if (r.name === "mint") html = mintView();
    else if (r.name === "faucet") html = faucetView();
    else if (r.name === "profile") html = profileView();
    else if (r.name === "activity") html = activityView();
    else if (r.name === "how") html = howView();
    else html = '<p class="empty">Page not found. <a href="#/">Go home</a></p>';
    $("#app").innerHTML = html;
    renderHeader();
    var nav = r.name === "home" ? "" : (r.name === "collection" || r.name === "nft" ? "explore" : r.name);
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
    state.wallet = { connected: false, address: null, chainId: null, balance: null, error: null };
    state.lastMint = null;
    render(); toast("Wallet disconnected from this site. Your local faucet data stays saved for this address.");
  }

  // ---------- Events ----------
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-action]");
    if (!el) return;
    var act = el.dataset.action, id = el.dataset.id;
    if (act === "connect") connectWallet();
    else if (act === "disconnect") disconnect();
    else if (act === "switch-bsc") switchChain();
    else if (act === "close-modal") closeModal();
    else if (act === "fcol") { state.filter.collection = el.dataset.col; render(); }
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
    if (e.target.id === "q") { state.filter.q = e.target.value; var pos = e.target.selectionStart; render(); var q = $("#q"); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (x) {} } }
  });
  document.addEventListener("change", function (e) {
    if (e.target.id === "status") { state.filter.status = e.target.value; render(); }
    if (e.target.id === "sort") { state.filter.sort = e.target.value; render(); }
  });

  window.addEventListener("hashchange", function () { render(); window.scrollTo(0, 0); });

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
      state.wallet.connected = true; state.wallet.address = accts[0];
      return eth.request({ method: "eth_chainId" }).then(function (cid) { state.wallet.chainId = cid; render(); return readBem(); }).then(render);
    }).catch(function () {});
  }

  hookProvider();
  render();
  restoreWallet();
})();
