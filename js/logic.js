// Pure logic for the TapeOut NFT marketplace concept (no DOM). Works in browser and Node.
// All faucet balances, mints, listings, offers and sales are LOCAL to this browser.
// Nothing here touches a blockchain or moves real $BEM.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TNM = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var VERSION = 1;
  var FAUCET_CURRENCY = "faucet $BEM (test)";
  var FAUCET_CLAIM = 500;
  var FAUCET_COOLDOWN_MS = 60 * 60 * 1000; // one claim per wallet per hour
  var MINT_FEE = 25;
  var MAX_SUPPLY_PER_COLLECTION = 40;

  var COLLECTIONS = [
    { id: "sigils", name: "Circuit Sigils", emblem: "circuit", theme: "TapeOut logic circuits", palette: "gold",
      description: "Example collection of logic-gate chips drawn as circuit sigils, inspired by TapeOut circuits." },
    { id: "reels", name: "Tape Reels", emblem: "tape", theme: "TapeCode punched tape", palette: "teal",
      description: "Example collection of punched-tape strips with code holes, inspired by TapeCode." },
    { id: "nodes", name: "DeWEB Nodes", emblem: "web", theme: "DeWEB network", palette: "violet",
      description: "Example collection of linked network nodes, inspired by TapeOut DeWEB." },
    { id: "wafers", name: "Fab X Wafers", emblem: "wafer", theme: "Fab X silicon", palette: "copper",
      description: "Example collection of silicon wafers with glowing dies, inspired by Fab X." },
    { id: "agents", name: "TapeTape Agents", emblem: "agent", theme: "TapeTape bots", palette: "ice",
      description: "Example collection of small circuit bots, inspired by TapeTape agents." }
  ];

  // Fictional example collectors. Names are always shown masked.
  var BOTS = [
    { key: "b1", name: "CircuitFox" }, { key: "b2", name: "NandQueen" },
    { key: "b3", addr: "0x7a3f9c1e5b2d4a6f8c0e1d3b5a7f9c1e3d5b2a91" },
    { key: "b4", name: "BemMiner" }, { key: "b5", addr: "0x4c2e8a0f6d1b3c5e7a9f1d3b5c7e9a1f3b5d7c42" },
    { key: "b6", name: "TapePilot" }, { key: "b7", name: "LogicGate" },
    { key: "b8", addr: "0x9d1f3b5a7c9e1f3b5d7a9c1e3f5b7d9a1c3e5f08" },
    { key: "b9", name: "WaferKid" }, { key: "b10", name: "HashRider" }
  ];

  var TRAITS = {
    sigils: { Gate: ["AND", "OR", "NOT", "NAND", "XOR"], Pins: ["8", "16", "24", "32"], Finish: ["Matte", "Gloss", "Brushed"] },
    reels: { Pattern: ["Binary", "Parity", "Loop", "Branch"], Holes: ["Sparse", "Dense"], Stock: ["Gold", "Copper", "Silver"] },
    nodes: { Links: ["Ring", "Star", "Mesh"], Nodes: ["6", "7", "8"], Signal: ["Pulse", "Steady", "Burst"] },
    wafers: { Dies: ["Few", "Some", "Many"], Grade: ["Prototype", "Pilot", "Production"], Edge: ["Flat", "Notch"] },
    agents: { Antenna: ["Single", "Twin"], Eyes: ["Visor", "Round", "Smile"], Core: ["Amber", "Ice", "Teal"] }
  };

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function round2(n) { return Math.round(n * 100) / 100; }
  function hashStr(s) {
    var h = 2166136261 >>> 0; s = String(s);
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

  function maskName(name) {
    name = String(name || "").trim();
    if (!name) return "***";
    if (name.length <= 3) return name.charAt(0) + "**";
    return name.slice(0, 2) + "*".repeat(Math.max(2, Math.min(5, name.length - 3))) + name.charAt(name.length - 1);
  }
  function shortAddress(a) {
    if (!a || typeof a !== "string" || a.length < 10) return a || "";
    return a.slice(0, 6) + "…" + a.slice(-4);
  }
  function isAddress(a) { return typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a); }

  function botLabel(key) {
    for (var i = 0; i < BOTS.length; i++) if (BOTS[i].key === key) return BOTS[i].name ? maskName(BOTS[i].name) : shortAddress(BOTS[i].addr);
    return key;
  }
  // owner is "bot:b1", "user:0xabc...", or null
  function ownerLabel(owner, me) {
    if (!owner) return "Unminted";
    if (owner.indexOf("bot:") === 0) return botLabel(owner.slice(4));
    if (owner.indexOf("user:") === 0) {
      var a = owner.slice(5);
      return me && a.toLowerCase() === String(me).toLowerCase() ? "You" : shortAddress(a);
    }
    return owner;
  }
  function userOwner(addr) { return "user:" + String(addr).toLowerCase(); }

  function findCollection(id) {
    for (var i = 0; i < COLLECTIONS.length; i++) if (COLLECTIONS[i].id === id) return COLLECTIONS[i];
    return null;
  }

  var PALETTES = ["gold", "copper", "teal", "violet", "ice"];
  function makeTraits(colId, seed) {
    var r = rngFrom("traits|" + seed), out = [], spec = TRAITS[colId] || {};
    Object.keys(spec).forEach(function (k) { var arr = spec[k]; out.push({ trait: k, value: arr[Math.floor(r() * arr.length)] }); });
    return out;
  }

  function seedNfts() {
    var list = [];
    COLLECTIONS.forEach(function (c, ci) {
      for (var n = 1; n <= 8; n++) {
        var id = c.id + "-" + n;
        var r = rngFrom("seed|" + id);
        var owner = "bot:" + BOTS[Math.floor(r() * BOTS.length)].key;
        var listed = r() < 0.62;
        var price = listed ? round2(30 + Math.floor(r() * 35) * 10 + Math.floor(r() * 10) / 10 * 0) : null;
        var offers = [];
        if (r() < 0.55) {
          var b = BOTS[Math.floor(r() * BOTS.length)].key;
          var base = listed ? price : 40 + Math.floor(r() * 20) * 10;
          offers.push({ id: "o-" + id + "-1", from: "bot:" + b, amount: round2(Math.max(10, base * (0.55 + r() * 0.35))), at: null });
        }
        list.push({
          id: id, collectionId: c.id, number: n, name: c.name + " #" + String(n).padStart(3, "0"),
          seed: id + "-" + ci, emblem: c.emblem,
          palette: r() < 0.6 ? c.palette : PALETTES[Math.floor(r() * PALETTES.length)],
          traits: makeTraits(c.id, id), owner: owner, listed: listed, price: price, offers: offers,
          minted: true, example: true, createdBy: owner
        });
      }
    });
    return list;
  }

  var SEED_ACTIVITY = [
    ["b1", "buy", "sigils-2", 120, 52], ["b3", "list", "reels-4", 90, 47], ["b6", "offer", "wafers-1", 60, 41],
    ["b4", "mint", "agents-6", 25, 36], ["b2", "sale", "nodes-3", 150, 30], ["b8", "buy", "reels-7", 80, 24],
    ["b7", "offer", "sigils-5", 70, 19], ["b9", "list", "agents-2", 110, 15], ["b5", "buy", "wafers-6", 200, 11],
    ["b10", "mint", "nodes-8", 25, 7], ["b1", "sale", "reels-1", 95, 4], ["b6", "offer", "nodes-5", 45, 2]
  ];

  function newMarketState(now) {
    now = now || Date.now();
    var nfts = seedNfts();
    var activity = SEED_ACTIVITY.map(function (e, i) {
      return { id: "sa" + i, who: "bot:" + e[0], type: e[1], nftId: e[2], amount: e[3], at: new Date(now - e[4] * 60000).toISOString(), example: true };
    });
    return { version: VERSION, nfts: nfts, activity: activity, wallets: {}, nextOffer: 1, nextMint: 1, createdAt: new Date(now).toISOString() };
  }

  function findNft(state, id) {
    for (var i = 0; i < state.nfts.length; i++) if (state.nfts[i].id === id) return state.nfts[i];
    return null;
  }

  function walletRecord(state, addr, create) {
    var k = String(addr).toLowerCase();
    if (!state.wallets[k] && create) state.wallets[k] = { faucet: 0, claims: 0, lastClaimAt: null, volume: 0, trades: 0 };
    return state.wallets[k] || null;
  }
  function faucetBalance(state, addr) { var w = walletRecord(state, addr); return w ? w.faucet : 0; }

  function validAmount(x) {
    var n = Number(x);
    if (x === "" || x === null || x === undefined || !isFinite(n)) return null;
    n = round2(n);
    if (!(n > 0) || n > 1000000) return null;
    return n;
  }

  function log(state, who, type, nftId, amount, now) {
    state.activity.unshift({ id: "a" + now + "-" + Math.floor(Math.random() * 1e6), who: who, type: type, nftId: nftId, amount: amount, at: new Date(now).toISOString() });
    state.activity = state.activity.slice(0, 80);
  }

  function fail(state, error) { return { ok: false, error: error, state: state }; }
  function done(state, extra) { var r = { ok: true, state: state }; for (var k in extra) r[k] = extra[k]; return r; }

  function claimStatus(state, addr, now) {
    var w = walletRecord(state, addr);
    if (!w || !w.lastClaimAt) return { ready: true, waitMs: 0 };
    var left = FAUCET_COOLDOWN_MS - (now - w.lastClaimAt);
    return left > 0 ? { ready: false, waitMs: left } : { ready: true, waitMs: 0 };
  }

  function claimFaucet(state, addr, now) {
    now = now || Date.now();
    if (!isAddress(addr)) return fail(state, "Connect a wallet to use the faucet.");
    state = clone(state);
    var st = claimStatus(state, addr, now);
    if (!st.ready) return fail(state, "Faucet cooldown: next claim in " + Math.ceil(st.waitMs / 60000) + " min.");
    var w = walletRecord(state, addr, true);
    w.faucet = round2(w.faucet + FAUCET_CLAIM);
    w.claims += 1;
    w.lastClaimAt = now;
    log(state, userOwner(addr), "faucet", null, FAUCET_CLAIM, now);
    return done(state, { amount: FAUCET_CLAIM, balance: w.faucet });
  }

  function isOwner(nft, addr) { return !!addr && nft.owner === userOwner(addr); }

  function buyNft(state, addr, nftId, now) {
    now = now || Date.now();
    if (!isAddress(addr)) return fail(state, "Connect a wallet to buy.");
    state = clone(state);
    var nft = findNft(state, nftId);
    if (!nft) return fail(state, "NFT not found.");
    if (!nft.listed) return fail(state, "This NFT is not listed for sale.");
    if (isOwner(nft, addr)) return fail(state, "You already own this NFT.");
    var w = walletRecord(state, addr, true);
    if (w.faucet < nft.price) return fail(state, "Not enough faucet $BEM (test). Claim more from the faucet.");
    var price = nft.price, seller = nft.owner;
    w.faucet = round2(w.faucet - price);
    if (seller && seller.indexOf("user:") === 0) {
      var sw = walletRecord(state, seller.slice(5), true);
      sw.faucet = round2(sw.faucet + price);
      sw.volume = round2(sw.volume + price); sw.trades += 1;
    }
    // refund escrowed offers made by this buyer on this NFT
    nft.offers = nft.offers.filter(function (o) {
      if (o.from === userOwner(addr)) { w.faucet = round2(w.faucet + o.amount); return false; }
      return true;
    });
    nft.owner = userOwner(addr);
    nft.listed = false; nft.price = null;
    w.volume = round2(w.volume + price); w.trades += 1;
    log(state, userOwner(addr), "buy", nft.id, price, now);
    return done(state, { price: price });
  }

  function listNft(state, addr, nftId, price, now) {
    now = now || Date.now();
    if (!isAddress(addr)) return fail(state, "Connect a wallet to list.");
    var p = validAmount(price);
    if (p === null) return fail(state, "Enter a price above 0 faucet $BEM (test).");
    state = clone(state);
    var nft = findNft(state, nftId);
    if (!nft) return fail(state, "NFT not found.");
    if (!isOwner(nft, addr)) return fail(state, "Only the owner can list this NFT.");
    var relist = nft.listed;
    nft.listed = true; nft.price = p;
    log(state, userOwner(addr), relist ? "reprice" : "list", nft.id, p, now);
    return done(state, { price: p });
  }

  function unlistNft(state, addr, nftId, now) {
    now = now || Date.now();
    state = clone(state);
    var nft = findNft(state, nftId);
    if (!nft) return fail(state, "NFT not found.");
    if (!isOwner(nft, addr)) return fail(state, "Only the owner can unlist this NFT.");
    if (!nft.listed) return fail(state, "This NFT is not listed.");
    nft.listed = false; nft.price = null;
    log(state, userOwner(addr), "unlist", nft.id, null, now);
    return done(state);
  }

  // Offers are escrowed: the faucet $BEM is held until the offer is accepted, declined or cancelled.
  function makeOffer(state, addr, nftId, amount, now) {
    now = now || Date.now();
    if (!isAddress(addr)) return fail(state, "Connect a wallet to make an offer.");
    var a = validAmount(amount);
    if (a === null) return fail(state, "Enter an offer above 0 faucet $BEM (test).");
    state = clone(state);
    var nft = findNft(state, nftId);
    if (!nft) return fail(state, "NFT not found.");
    if (isOwner(nft, addr)) return fail(state, "You cannot make an offer on your own NFT.");
    var me = userOwner(addr);
    if (nft.offers.some(function (o) { return o.from === me; })) return fail(state, "You already have an open offer on this NFT. Cancel it first.");
    var w = walletRecord(state, addr, true);
    if (w.faucet < a) return fail(state, "Not enough faucet $BEM (test) for this offer.");
    w.faucet = round2(w.faucet - a);
    nft.offers.push({ id: "uo" + (state.nextOffer++), from: me, amount: a, at: new Date(now).toISOString() });
    log(state, me, "offer", nft.id, a, now);
    return done(state, { amount: a });
  }

  function cancelOffer(state, addr, nftId, offerId, now) {
    now = now || Date.now();
    state = clone(state);
    var nft = findNft(state, nftId);
    if (!nft) return fail(state, "NFT not found.");
    var idx = -1;
    nft.offers.forEach(function (o, i) { if (o.id === offerId) idx = i; });
    if (idx < 0) return fail(state, "Offer not found.");
    var o = nft.offers[idx];
    if (o.from !== userOwner(addr)) return fail(state, "You can only cancel your own offer.");
    nft.offers.splice(idx, 1);
    var w = walletRecord(state, addr, true);
    w.faucet = round2(w.faucet + o.amount);
    log(state, userOwner(addr), "cancel-offer", nft.id, o.amount, now);
    return done(state, { refund: o.amount });
  }

  function refundOffer(state, o) {
    if (o.from.indexOf("user:") === 0) {
      var w = walletRecord(state, o.from.slice(5), true);
      w.faucet = round2(w.faucet + o.amount);
    }
  }

  // Owner accepts an offer: NFT goes to the bidder, owner receives the escrowed faucet $BEM.
  function acceptOffer(state, addr, nftId, offerId, now) {
    now = now || Date.now();
    state = clone(state);
    var nft = findNft(state, nftId);
    if (!nft) return fail(state, "NFT not found.");
    if (!isOwner(nft, addr)) return fail(state, "Only the owner can accept an offer.");
    var offer = null;
    nft.offers.forEach(function (o) { if (o.id === offerId) offer = o; });
    if (!offer) return fail(state, "Offer not found.");
    var w = walletRecord(state, addr, true);
    w.faucet = round2(w.faucet + offer.amount);
    w.volume = round2(w.volume + offer.amount); w.trades += 1;
    nft.offers.forEach(function (o) { if (o.id !== offerId) refundOffer(state, o); });
    nft.offers = [];
    nft.owner = offer.from;
    nft.listed = false; nft.price = null;
    if (offer.from.indexOf("user:") === 0) {
      var bw = walletRecord(state, offer.from.slice(5), true);
      bw.volume = round2(bw.volume + offer.amount); bw.trades += 1;
    }
    log(state, userOwner(addr), "sale", nft.id, offer.amount, now);
    return done(state, { amount: offer.amount, buyer: offer.from });
  }

  function declineOffer(state, addr, nftId, offerId, now) {
    now = now || Date.now();
    state = clone(state);
    var nft = findNft(state, nftId);
    if (!nft) return fail(state, "NFT not found.");
    if (!isOwner(nft, addr)) return fail(state, "Only the owner can decline an offer.");
    var idx = -1;
    nft.offers.forEach(function (o, i) { if (o.id === offerId) idx = i; });
    if (idx < 0) return fail(state, "Offer not found.");
    var o = nft.offers[idx];
    refundOffer(state, o);
    nft.offers.splice(idx, 1);
    log(state, userOwner(addr), "decline-offer", nft.id, o.amount, now);
    return done(state);
  }

  function mintNft(state, addr, collectionId, now) {
    now = now || Date.now();
    if (!isAddress(addr)) return fail(state, "Connect a wallet to mint.");
    var col = findCollection(collectionId);
    if (!col) return fail(state, "Choose a collection.");
    state = clone(state);
    var w = walletRecord(state, addr, true);
    if (w.faucet < MINT_FEE) return fail(state, "Not enough faucet $BEM (test) to mint. Minting costs " + MINT_FEE + " faucet $BEM.");
    var count = state.nfts.filter(function (n) { return n.collectionId === col.id; }).length;
    if (count >= MAX_SUPPLY_PER_COLLECTION) return fail(state, "This example collection reached its concept supply of " + MAX_SUPPLY_PER_COLLECTION + ".");
    w.faucet = round2(w.faucet - MINT_FEE);
    var num = count + 1;
    var id = col.id + "-m" + (state.nextMint++);
    var seed = id + "|" + String(addr).toLowerCase() + "|" + now;
    var r = rngFrom(seed);
    var nft = {
      id: id, collectionId: col.id, number: num, name: col.name + " #" + String(num).padStart(3, "0"),
      seed: seed, emblem: col.emblem, palette: r() < 0.5 ? col.palette : PALETTES[Math.floor(r() * PALETTES.length)],
      traits: makeTraits(col.id, seed), owner: userOwner(addr), listed: false, price: null, offers: [],
      minted: true, example: false, createdBy: userOwner(addr), mintedAt: new Date(now).toISOString()
    };
    state.nfts.push(nft);
    log(state, userOwner(addr), "mint", nft.id, MINT_FEE, now);
    return done(state, { nft: nft });
  }

  // Simulated collectors: occasionally list, buy or offer on the local example market.
  function botTick(state, now, rand) {
    now = now || Date.now();
    rand = rand || Math.random;
    state = clone(state);
    var bot = "bot:" + BOTS[Math.floor(rand() * BOTS.length)].key;
    var roll = rand();
    var listed = state.nfts.filter(function (n) { return n.listed && n.owner !== bot; });
    var owned = state.nfts.filter(function (n) { return n.owner === bot && !n.listed; });
    if (roll < 0.4 && listed.length) {
      // bot buys a listed NFT (not from a user listing at a wild price: bots only buy <= 400)
      var cands = listed.filter(function (n) { return n.price <= 400; });
      if (!cands.length) return { state: state, changed: false };
      var nft = cands[Math.floor(rand() * cands.length)];
      var price = nft.price, seller = nft.owner;
      if (seller && seller.indexOf("user:") === 0) {
        var sw = walletRecord(state, seller.slice(5), true);
        sw.faucet = round2(sw.faucet + price); sw.volume = round2(sw.volume + price); sw.trades += 1;
      }
      nft.offers.forEach(function (o) { refundOffer(state, o); });
      nft.offers = [];
      nft.owner = bot; nft.listed = false; nft.price = null;
      log(state, bot, seller && seller.indexOf("user:") === 0 ? "sale" : "buy", nft.id, price, now);
      return { state: state, changed: true };
    }
    if (roll < 0.7) {
      var pool = state.nfts.filter(function (n) { return n.owner !== bot; });
      var t = pool[Math.floor(rand() * pool.length)];
      if (!t || t.offers.some(function (o) { return o.from === bot; })) return { state: state, changed: false };
      var base = t.listed ? t.price : 60 + Math.floor(rand() * 10) * 10;
      var amt = round2(Math.max(5, base * (0.5 + rand() * 0.4)));
      t.offers.push({ id: "bo" + now + "-" + Math.floor(rand() * 1e5), from: bot, amount: amt, at: new Date(now).toISOString() });
      log(state, bot, "offer", t.id, amt, now);
      return { state: state, changed: true };
    }
    if (owned.length) {
      var u = owned[Math.floor(rand() * owned.length)];
      u.listed = true; u.price = round2(40 + Math.floor(rand() * 30) * 10);
      log(state, bot, "list", u.id, u.price, now);
      return { state: state, changed: true };
    }
    return { state: state, changed: false };
  }

  function ownedBy(state, addr) { var me = userOwner(addr); return state.nfts.filter(function (n) { return n.owner === me; }); }
  function offersBy(state, addr) {
    var me = userOwner(addr), out = [];
    state.nfts.forEach(function (n) { n.offers.forEach(function (o) { if (o.from === me) out.push({ nft: n, offer: o }); }); });
    return out;
  }
  function offersReceived(state, addr) {
    var out = [];
    ownedBy(state, addr).forEach(function (n) { n.offers.forEach(function (o) { out.push({ nft: n, offer: o }); }); });
    return out;
  }
  function floorPrice(state, collectionId) {
    var prices = state.nfts.filter(function (n) { return n.collectionId === collectionId && n.listed; }).map(function (n) { return n.price; });
    return prices.length ? Math.min.apply(null, prices) : null;
  }
  function collectionStats(state, collectionId) {
    var items = state.nfts.filter(function (n) { return n.collectionId === collectionId; });
    var owners = {};
    items.forEach(function (n) { owners[n.owner] = 1; });
    return { items: items.length, listed: items.filter(function (n) { return n.listed; }).length, floor: floorPrice(state, collectionId), owners: Object.keys(owners).length };
  }

  function resetWallet(state, addr) {
    state = clone(state);
    var me = userOwner(addr);
    // remove NFTs this wallet minted; return bought NFTs to a fictional collector
    state.nfts = state.nfts.filter(function (n) { return !(n.createdBy === me && !n.example); });
    state.nfts.forEach(function (n) {
      if (n.owner === me) { n.owner = "bot:" + BOTS[hashStr(n.id) % BOTS.length].key; }
      n.offers = n.offers.filter(function (o) { return o.from !== me; });
    });
    delete state.wallets[String(addr).toLowerCase()];
    state.activity = state.activity.filter(function (a) { return a.who !== me; });
    return state;
  }

  function chainName(chainId) {
    var map = { "0xc4": "X Layer Mainnet", "0xc3": "X Layer Testnet", "0x1": "Ethereum Mainnet", "0x38": "BNB Smart Chain", "0x61": "BNB Testnet", "0x2105": "Base", "0xa4b1": "Arbitrum One", "0x89": "Polygon" };
    if (!chainId) return "Unknown network";
    return map[String(chainId).toLowerCase()] || ("Chain " + parseInt(chainId, 16));
  }

  // Format a BEM balance (8 decimals) from a hex eth_call result.
  function formatBemUnits(hex) {
    var raw = BigInt(hex);
    var whole = raw / 100000000n;
    var frac = (raw % 100000000n).toString().padStart(8, "0").slice(0, 4).replace(/0+$/, "");
    return whole.toLocaleString("en-US") + (frac ? "." + frac : "");
  }

  return {
    VERSION: VERSION, FAUCET_CURRENCY: FAUCET_CURRENCY, FAUCET_CLAIM: FAUCET_CLAIM, FAUCET_COOLDOWN_MS: FAUCET_COOLDOWN_MS,
    MINT_FEE: MINT_FEE, MAX_SUPPLY_PER_COLLECTION: MAX_SUPPLY_PER_COLLECTION,
    COLLECTIONS: COLLECTIONS, BOTS: BOTS, newMarketState: newMarketState, findNft: findNft, findCollection: findCollection,
    walletRecord: walletRecord, faucetBalance: faucetBalance, claimStatus: claimStatus, claimFaucet: claimFaucet,
    buyNft: buyNft, listNft: listNft, unlistNft: unlistNft, makeOffer: makeOffer, cancelOffer: cancelOffer,
    acceptOffer: acceptOffer, declineOffer: declineOffer, mintNft: mintNft, botTick: botTick,
    ownedBy: ownedBy, offersBy: offersBy, offersReceived: offersReceived, floorPrice: floorPrice, collectionStats: collectionStats,
    resetWallet: resetWallet, maskName: maskName, shortAddress: shortAddress, isAddress: isAddress, ownerLabel: ownerLabel,
    userOwner: userOwner, chainName: chainName, formatBemUnits: formatBemUnits, round2: round2, validAmount: validAmount
  };
});
