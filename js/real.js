(function () {
  "use strict";
  // Pages for the real-only site: home, OKX listings snapshot, create-collection (user wallet), profile.
  var T = window.TCT;
  var esc = T.esc, short = T.short, S = T.state;
  var XLAYER = 196;
  var STORE_CREATED = "tnm.created.v1";
  var C = { page: 1, q: "", creating: false, msg: null, form: { name: "", symbol: "", baseURI: "", maxSupply: "" }, created: loadCreated(), artifact: null };

  function loadCreated() { try { return JSON.parse(localStorage.getItem(STORE_CREATED) || "[]"); } catch (e) { return []; } }
  function saveCreated() { try { localStorage.setItem(STORE_CREATED, JSON.stringify(C.created)); } catch (e) {} }
  function rerender() { if (window.__tnmRender) window.__tnmRender(); }

  // ---------- home ----------
  function homeView(me) {
    T.loadOkx().then(function () { if (!C.okxHome) { C.okxHome = true; rerender(); } });
    var okx = S.okx;
    return '<section class="tc-hero" data-testid="real-home"><div><span class="pill pill-real">Real · X Layer</span>' +
      '<h1>TapeOut NFT Marketplace</h1>' +
      '<p>Buy and sell real <b>TapeCode-Test1</b> NFTs with <b>OKB</b> through our own marketplace contract on X Layer. Connect your wallet to list, buy or make offers. Your wallet signs every transaction.</p>' +
      '<div class="hero-actions"><a class="btn btn-primary btn-lg" href="#/collection/tapecode-test1" data-testid="hero-collection">Open TapeCode-Test1</a>' +
      '<a class="btn btn-lg" href="#/collection/tapecode-test1/listed" data-testid="hero-okx">For sale</a>' +
      '<a class="btn btn-lg btn-outline" href="#/create" data-testid="hero-create">Create NFT collection</a>' +
      (me ? "" : '<button class="btn btn-lg" data-action="connect" data-testid="hero-connect">Connect wallet</button>') + '</div></div></section>' +
      T.featuredStrip() +
      '<div class="sec-head"><h2>OKX listings of TapeCode-Test1</h2><a href="#/collection/tapecode-test1/listed">See all for sale →</a></div>' +
      (okx ? '<p class="muted">OKX shows <b data-testid="home-okx-count">' + okx.count + '</b> TapeCode-Test1 listings, floor <b>' + esc(okx.listings[0].price) + ' OKB</b>. Snapshot from ' + esc(T.okxTime()) + '. ' + (window.OKXBUY && OKXBUY.enabled() ? 'These are OKX listings. Use "Buy" to buy them here with your own wallet, or open them on OKX.' : 'These are OKX listings and can only be bought on OKX.') + '</p>'
        : '<p class="muted">' + (S.okxError ? "OKX listing snapshot could not be loaded: " + esc(S.okxError) : "Loading OKX listing snapshot…") + '</p>') +
      '<div class="sec-head"><h2>Marketplace contract</h2></div>' +
      '<p class="muted">TapeOutMarketplaceOKB on X Layer: <a class="mono" href="https://www.oklink.com/x-layer/address/' + T.MARKET + '" target="_blank" rel="noopener">' + T.MARKET + '</a>. Fee 0%. The NFT stays in the seller\'s wallet until it is sold.</p>';
  }

  // ---------- OKX listings ----------
  var OKX_PAGE = 48;
  var TIERMAP = null;
  function loadTierMap() {
    if (TIERMAP) return;
    fetch("data/tapecode-tiers.json").then(function (r) { return r.json(); }).then(function (j) {
      TIERMAP = {};
      for (var i = 0; i < j.codes.length; i++) { var c = j.codes.charAt(i); if (c !== "0") TIERMAP[j.firstTokenId + i] = j.tiers.filter(function (t) { return t.code === c; })[0]; }
      rerender();
    }).catch(function () {});
  }
  function okxView(me) {
    loadTierMap();
    T.loadOkx().then(function () { if (!C.okxLoaded) { C.okxLoaded = true; rerender(); } });
    var okx = S.okx;
    var head = '<div class="sec-head" style="margin-top:4px"><div><h1 style="margin:0">OKX listings · TapeCode-Test1 <span class="pill pill-okx">OKX</span></h1>' +
      '<p class="muted small" style="margin:4px 0 0">Real listing prices from the OKX NFT marketplace. These are <b>OKX listings</b>: they are held by OKX\'s marketplace contracts and <b>cannot be bought through our marketplace contract</b>. ' + (window.OKXBUY && OKXBUY.enabled() ? 'Use "Buy" to buy them here: the site checks the OKX purchase transaction, then you confirm it in your own wallet. If that fails, use the OKX link.' : 'Use "Buy on OKX" to buy them on OKX.') + '</p></div></div>';
    if (!okx) return head + '<p class="empty">' + (S.okxError ? "The OKX listing snapshot could not be loaded (" + esc(S.okxError) + "). No prices are shown." : "Loading OKX listings…") + '</p>';
    var note = '<div class="tc-status" data-testid="okx-snapshot-note"><b>Snapshot, not live.</b> Your browser cannot read OKX directly because OKX does not allow other websites to fetch its data (CORS). ' +
      'These listings were copied from OKX\'s public listing data on <b data-testid="okx-time">' + esc(T.okxTime()) + '</b>. Prices may have changed on OKX since then; the OKX page shows the current price.</div>';
    var q = C.q.trim().replace(/^#/, "");
    var list = okx.listings.filter(function (l) { return !q || String(l.tokenId).indexOf(q) === 0; });
    var pages = Math.max(1, Math.ceil(list.length / OKX_PAGE));
    if (C.page > pages) C.page = pages;
    var vis = list.slice((C.page - 1) * OKX_PAGE, C.page * OKX_PAGE);
    var visIds = vis.map(function (l) { return Number(l.tokenId); });
    var visKey = visIds.join(",");
    if (visIds.length && C.okxImgKey !== visKey) {
      C.okxImgKey = visKey;
      T.loadMeta(visIds).then(function () { rerender(); });
    }
    var rows = vis.map(function (l) {
      var mine = me && l.owner && l.owner.toLowerCase() === me.toLowerCase();
      var tr = TIERMAP && TIERMAP[l.tokenId];
      return '<tr data-testid="okx-row" data-id="' + l.tokenId + '"><td><a class="col-cell okx-item-cell" href="#/tapecode/' + l.tokenId + '"><span class="okx-thumb" data-testid="okx-thumb">' + T.imgHtml(l.tokenId, "okx-thumb-img") + '</span><span class="nm">TapeCode-Test1 #' + l.tokenId + '</span></a>' + (tr ? ' <span class="pill tier tier-' + tr.code + '" data-testid="okx-tier">' + esc(tr.name) + '</span>' : "") + '</td>' +
        '<td><span class="pill pill-okx">OKX listing</span></td>' +
        '<td><b data-testid="okx-price">' + esc(l.price) + ' ' + esc(l.currency) + '</b>' + (l.usd ? '<div class="small muted">about $' + esc(Number(l.usd).toFixed(2)) + '</div>' : "") + '</td>' +
        '<td class="mono">' + esc(mine ? "You" : short(l.owner)) + '</td>' +
        '<td class="small muted">' + (l.expiresAt ? esc(new Date(l.expiresAt).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" })) : "—") + '</td>' +
        '<td>' + (window.OKXBUY ? OKXBUY.buttonHtml(l.tokenId, mine, "btn btn-sm btn-primary", "okx-buy-link") : '<a class="btn btn-sm btn-primary" href="' + T.okxUrl(l.tokenId) + '" target="_blank" rel="noopener" data-testid="okx-buy-link">' + (mine ? "View on OKX ↗" : "Buy on OKX ↗") + '</a>') + '</td></tr>';
    }).join("");
    return head + note +
      '<div class="explore-bar tc-bar"><input type="search" id="okxQ" placeholder="Search by token number" value="' + esc(C.q) + '" aria-label="Search OKX listings by token number" data-testid="okx-search" />' +
      '<span class="count" data-testid="okx-count">' + list.length + ' OKX listings</span><span class="small muted">Sorted by lowest price</span></div>' +
      (vis.length ? '<div class="table-wrap rank-wrap"><table class="table"><thead><tr><th>Item</th><th>Source</th><th>OKX price</th><th>Owner</th><th>Expires</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '<p class="empty">No OKX listings match.</p>') +
      (list.length > OKX_PAGE ? '<div class="tc-pager"><button class="btn" data-action="okx-page" data-dir="-1"' + (C.page <= 1 ? " disabled" : "") + '>← Previous</button><span class="small muted">Page ' + C.page + ' of ' + pages + '</span><button class="btn" data-action="okx-page" data-dir="1"' + (C.page >= pages ? " disabled" : "") + '>Next →</button></div>' : "");
  }

  // ---------- create collection ----------
  function artifact() {
    if (C.artifact) return Promise.resolve(C.artifact);
    return fetch("contracts/build/TapeOutUserCollection.json").then(function (r) { if (!r.ok) throw new Error("artifact HTTP " + r.status); return r.json(); }).then(function (j) { C.artifact = j; return j; });
  }
  // ABI-encode constructor args (string,string,string,uint256) without a web3 library.
  function utf8Hex(s) { var b = new TextEncoder().encode(s); var h = ""; for (var i = 0; i < b.length; i++) h += b[i].toString(16).padStart(2, "0"); return { hex: h, len: b.length }; }
  function w(n) { return BigInt(n).toString(16).padStart(64, "0"); }
  function encodeStrings(strs) {
    var head = "", tail = "", offset = 32 * (strs.length + 1);
    strs.forEach(function (s) {
      var u = utf8Hex(s);
      head += w(offset);
      var padded = u.hex + "0".repeat((64 - (u.hex.length % 64)) % 64);
      tail += w(u.len) + padded;
      offset += 32 + padded.length / 2;
    });
    return head;
  }
  function stringsTail(strs) {
    var tail = "";
    strs.forEach(function (s) {
      var u = utf8Hex(s);
      var padded = u.hex + "0".repeat((64 - (u.hex.length % 64)) % 64);
      tail += w(u.len) + padded;
    });
    return tail;
  }
  function encodeConstructor(name, symbol, baseURI, maxSupply) {
    var strs = [name, symbol, baseURI];
    return encodeStrings(strs) + w(maxSupply || 0) + stringsTail(strs);
  }
  function createView(me) {
    var f = C.form;
    var mine = C.created.filter(function (c) { return me && c.deployer.toLowerCase() === me.toLowerCase(); });
    return '<section class="create" data-testid="create-page"><h1>Create an NFT collection on X Layer</h1>' +
      '<p class="muted">Deploy your own ERC-721 collection to X Layer mainnet. <b>Your connected wallet</b> signs the deployment and pays the gas in OKB. The deploying wallet becomes the collection owner and can mint NFTs and set the metadata link.</p>' +
      '<div class="tc-status"><b>Note:</b> our marketplace contract (TapeOutMarketplaceOKB) works only with TapeCode-Test1, so NFTs from a new collection <b>cannot be listed or sold on this marketplace yet</b>. You still own the collection and can mint and transfer its NFTs.</div>' +
      (!me ? '<div class="notice" data-testid="connect-prompt"><b>Main account</b><p>Connect a browser wallet to deploy a collection.</p>' + (window.ethereum ? '<button class="btn btn-primary" data-action="connect" style="margin-top:10px">Connect wallet</button>' : '<p>No browser wallet detected. Install MetaMask or Rabby, then reload.</p>') + '</div>' : "") +
      '<div class="panel create-form">' +
      '<label>Collection name<input id="ccName" maxlength="60" value="' + esc(f.name) + '" placeholder="My TapeOut Collection" data-testid="cc-name" /></label>' +
      '<label>Symbol<input id="ccSymbol" maxlength="12" value="' + esc(f.symbol) + '" placeholder="MTOC" data-testid="cc-symbol" /></label>' +
      '<label>Metadata base link (optional)<input id="ccBase" value="' + esc(f.baseURI) + '" placeholder="https://example.com/metadata/" data-testid="cc-base" /><small class="muted">tokenURI = this link + token number. You can change it later as the owner.</small></label>' +
      '<label>Max supply (optional)<input id="ccMax" inputmode="numeric" value="' + esc(f.maxSupply) + '" placeholder="0 = no limit" data-testid="cc-max" /></label>' +
      '<button class="btn btn-primary" data-action="cc-deploy" data-testid="cc-deploy"' + (!me || C.creating ? " disabled" : "") + '>Deploy collection on X Layer</button>' +
      (C.msg ? '<p class="tc-msg small ' + (C.msg.err ? "down" : (C.msg.ok ? "up" : "muted")) + '" data-testid="cc-msg">' + C.msg.html + '</p>' : "") +
      '</div>' +
      '<div class="sec-head"><h2>Collections deployed from this browser</h2></div>' +
      (C.created.length ? '<div class="table-wrap"><table class="table" data-testid="cc-list"><thead><tr><th>Name</th><th>Symbol</th><th>Contract</th><th>Deployer</th><th>Mint</th></tr></thead><tbody>' +
        C.created.map(function (c, i) {
          var owner = me && c.deployer.toLowerCase() === me.toLowerCase();
          return '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.symbol) + '</td><td class="mono"><a href="https://www.oklink.com/x-layer/address/' + esc(c.address) + '" target="_blank" rel="noopener">' + esc(c.address) + '</a></td><td class="mono">' + esc(short(c.deployer)) + (owner ? " (You)" : "") + '</td>' +
            '<td>' + (owner ? '<input class="cc-mint-id" data-idx="' + i + '" inputmode="numeric" placeholder="Token #" style="width:90px" /> <button class="btn btn-sm" data-action="cc-mint" data-idx="' + i + '"' + (C.creating ? " disabled" : "") + '>Mint to me</button>' : '<span class="muted small">Only its deployer</span>') + '</td></tr>';
        }).join("") + '</tbody></table></div>' : '<p class="muted">None yet.</p>') +
      '</section>';
  }

  function deployCollection(me) {
    var f = C.form;
    f.name = (document.getElementById("ccName") || {}).value || ""; f.symbol = (document.getElementById("ccSymbol") || {}).value || "";
    f.baseURI = (document.getElementById("ccBase") || {}).value || ""; f.maxSupply = (document.getElementById("ccMax") || {}).value || "";
    if (!f.name.trim() || !f.symbol.trim()) { C.msg = { err: true, html: "Enter a collection name and symbol." }; rerender(); return; }
    if (f.maxSupply && !/^\d+$/.test(f.maxSupply.trim())) { C.msg = { err: true, html: "Max supply must be a whole number." }; rerender(); return; }
    if (f.baseURI && !/^https?:\/\/|^ipfs:\/\//.test(f.baseURI.trim())) { C.msg = { err: true, html: "Metadata base link must start with https:// or ipfs://." }; rerender(); return; }
    C.creating = true; C.msg = { html: "Confirm the deployment in your wallet…" }; rerender();
    var sentHash = null;
    artifact().then(function (art) {
      return T.ensureXLayer().then(function () {
        var data = art.bytecode + encodeConstructor(f.name.trim(), f.symbol.trim(), f.baseURI.trim(), f.maxSupply.trim() || "0");
        return window.ethereum.request({ method: "eth_sendTransaction", params: [{ from: me, data: data }] });
      });
    }).then(function (hash) {
      sentHash = hash;
      C.msg = { html: 'Deployment sent. Waiting for confirmation… <a href="https://www.oklink.com/x-layer/tx/' + esc(hash) + '" target="_blank" rel="noopener">View transaction ↗</a>' }; rerender();
      return T.waitReceipt(hash);
    }).then(function (rc) {
      if (rc.status !== "0x1" || !rc.contractAddress) { C.msg = { err: true, html: "Deployment failed on-chain." }; return; }
      C.created.unshift({ name: f.name.trim(), symbol: f.symbol.trim(), address: rc.contractAddress, deployer: me, tx: sentHash, at: new Date().toISOString() });
      saveCreated();
      C.msg = { ok: true, html: 'Collection deployed at <a class="mono" href="https://www.oklink.com/x-layer/address/' + esc(rc.contractAddress) + '" target="_blank" rel="noopener" data-testid="cc-address">' + esc(rc.contractAddress) + '</a>.' };
      C.form = { name: "", symbol: "", baseURI: "", maxSupply: "" };
    }).catch(function (e) {
      C.msg = { err: true, html: "Deployment " + esc(e && e.code === 4001 ? "was rejected in the wallet." : "failed: " + ((e && e.message) || "unknown error")) };
    }).then(function () { C.creating = false; rerender(); });
  }

  function mintCreated(me, idx) {
    var c = C.created[idx]; if (!c) return;
    var inp = document.querySelector('.cc-mint-id[data-idx="' + idx + '"]');
    var id = inp && inp.value.trim();
    if (!/^\d+$/.test(id || "")) { C.msg = { err: true, html: "Enter a token number to mint." }; rerender(); return; }
    C.creating = true; C.msg = { html: "Confirm the mint in your wallet…" }; rerender();
    var data = "0x40c10f19" + me.slice(2).toLowerCase().padStart(64, "0") + BigInt(id).toString(16).padStart(64, "0");
    T.ensureXLayer().then(function () {
      return window.ethereum.request({ method: "eth_sendTransaction", params: [{ from: me, to: c.address, data: data }] });
    }).then(function (hash) {
      C.msg = { html: 'Mint sent. Waiting… <a href="https://www.oklink.com/x-layer/tx/' + esc(hash) + '" target="_blank" rel="noopener">View transaction ↗</a>' }; rerender();
      return T.waitReceipt(hash);
    }).then(function (rc) {
      C.msg = rc.status === "0x1" ? { ok: true, html: "Minted " + esc(c.name) + " #" + esc(id) + " to your wallet." } : { err: true, html: "Mint failed on-chain." };
    }).catch(function (e) {
      C.msg = { err: true, html: "Mint " + esc(e && e.code === 4001 ? "was rejected in the wallet." : "failed: " + ((e && e.message) || "unknown error")) };
    }).then(function () { C.creating = false; rerender(); });
  }

  // ---------- profile ----------
  function profileView(me, wallet) {
    if (!me) return '<h1>Profile</h1><div class="notice" data-testid="connect-prompt"><b>Main account</b><p>Connect a browser wallet to see your profile.</p>' + (window.ethereum ? '<button class="btn btn-primary" data-action="connect" data-testid="profile-connect" style="margin-top:10px">Connect wallet</button>' : '<p>No browser wallet detected. Install MetaMask, OKX Wallet or Rabby, then reload.</p>') + '</div>';
    if (S.okb[me.toLowerCase()] == null && T.readOkb) { S.okb[me.toLowerCase()] = "…"; T.readOkb(me).then(rerender); }
    var chain = wallet.chainId ? (parseInt(wallet.chainId, 16) === XLAYER ? "X Layer" : "Chain " + parseInt(wallet.chainId, 16)) : "…";
    var mine = C.created.filter(function (c) { return c.deployer.toLowerCase() === me.toLowerCase(); });
    return '<h1>Profile</h1><div class="panel" data-testid="real-profile"><p>Wallet <span class="mono" data-testid="profile-address">' + esc(me) + '</span></p>' +
      '<p>Network: <b>' + esc(chain) + '</b></p><p>Real $BEM on BNB Chain (read-only): <b data-testid="profile-real">' + esc(wallet.balance || "…") + '</b></p>' +
      '<p>OKB on X Layer: <b data-testid="tc-okb">' + esc(S.okb[me.toLowerCase()] || "…") + '</b></p>' +
      '<p><a href="#/create">Create an NFT collection</a> · <button class="btn btn-sm" data-action="disconnect" data-testid="profile-disconnect">Disconnect wallet</button></p>' +
      (T.profileNftsHtml ? T.profileNftsHtml(me) : '') +
      (mine.length ? '<p>Collections you deployed: ' + mine.map(function (c) { return '<a class="mono" href="https://www.oklink.com/x-layer/address/' + esc(c.address) + '" target="_blank" rel="noopener">' + esc(c.name) + '</a>'; }).join(", ") + '</p>' : "") + '</div>';
  }

  function howView() {
    return '<section class="how"><h1>How it works</h1><div class="how-grid">' +
      '<article><h3>1. Connect your wallet</h3><p>Connect MetaMask, OKX Wallet or Rabby. Switch to X Layer (chain 196) when asked.</p></article>' +
      '<article><h3>2. Sell</h3><p>Open a TapeCode-Test1 NFT you own, approve the marketplace for it, then list it for a price in OKB. The NFT stays in your wallet until it sells.</p></article>' +
      '<article><h3>3. Buy or offer</h3><p>Buy a listed NFT for its OKB price, or make an OKB offer. Offers are held in the contract until accepted or cancelled.</p></article>' +
      '<article><h3>4. OKX listings</h3><p>OKX listings are shown for reference. They cannot be bought through our contract.' + (window.OKXBUY && OKXBUY.enabled() ? ' You can buy them on this site: the site checks the OKX purchase transaction, then you confirm it in your own wallet.' : ' They are bought on OKX.') + '</p></article>' +
      '</div><h2>Safety</h2><ul><li>This site never asks for a private key or seed phrase.</li><li>Every transaction is shown and confirmed in your own wallet.</li><li>The marketplace contract is not audited.</li></ul></section>';
  }

  function handleAction(act, el, me) {
    if (act === "okx-page") { C.page = Math.max(1, C.page + Number(el.dataset.dir)); rerender(); window.scrollTo(0, 0); return true; }
    if (act === "cc-deploy") { if (me) deployCollection(me); return true; }
    if (act === "profile-retry") { if (T.resetProfile) T.resetProfile(); rerender(); return true; }
    if (act === "cc-mint") { if (me) mintCreated(me, Number(el.dataset.idx)); return true; }
    return false;
  }
  function handleInput(e) {
    var id = e.target.id;
    if (id === "okxQ") {
      C.q = e.target.value; C.page = 1; var pos = e.target.selectionStart; rerender();
      var q = document.getElementById("okxQ"); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (x) {} }
      return true;
    }
    if (id === "ccName") C.form.name = e.target.value;
    else if (id === "ccSymbol") C.form.symbol = e.target.value;
    else if (id === "ccBase") C.form.baseURI = e.target.value;
    else if (id === "ccMax") C.form.maxSupply = e.target.value;
    return false;
  }

  window.TNX = { homeView: homeView, okxView: okxView, createView: createView, profileView: profileView, howView: howView, handleAction: handleAction, handleInput: handleInput, _encodeConstructor: encodeConstructor, _state: C };
})();
